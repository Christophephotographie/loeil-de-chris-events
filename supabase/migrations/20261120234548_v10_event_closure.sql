-- Bootstrap for an isolated V10 project; existing compatible legacy tables are retained.
create table if not exists public.events (
  id uuid primary key,
  photographer_id uuid not null references auth.users(id),
  city text not null,
  name text not null,
  event_date date not null,
  event_number integer not null,
  publication_mode text not null check (publication_mode in ('manual','automatic')),
  status text not null check (status in ('active','finished')),
  started_at timestamptz not null,
  finished_at timestamptz,
  access_expires_at timestamptz
);
create table if not exists public.photos (
  id uuid primary key,
  event_id uuid not null references public.events(id),
  storage_path text not null,
  optimized_path text,
  status text not null check (status in ('pending','published','withdrawn')),
  published_at timestamptz
);
create index if not exists v10_event_published_photos on public.photos(event_id,id)
  where status='published';
alter table public.events enable row level security;
alter table public.photos enable row level security;
revoke all on public.events, public.photos from public, anon, authenticated;
grant select, insert, update on public.events, public.photos to authenticated;
grant select on public.events, public.photos to service_role;
create policy v10_events_owner on public.events to authenticated
  using (photographer_id=(select auth.uid()) and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer')='true')
  with check (photographer_id=(select auth.uid()) and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer')='true');
create policy v10_events_owner_guard on public.events as restrictive to authenticated
  using (photographer_id=(select auth.uid()) and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer')='true')
  with check (photographer_id=(select auth.uid()) and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer')='true');
create policy v10_photos_owner on public.photos to authenticated
  using (exists(select 1 from public.events e where e.id=event_id))
  with check (exists(select 1 from public.events e where e.id=event_id));
create policy v10_photos_owner_guard on public.photos as restrictive to authenticated
  using (exists(select 1 from public.events e where e.id=event_id))
  with check (exists(select 1 from public.events e where e.id=event_id));

create function public.v10_lock_event_closure() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then
    if new.status='finished' and (new.finished_at is null or new.finished_at>clock_timestamp()) then
      raise exception 'Clôture historique invalide';
    end if;
  else
    if new.id is distinct from old.id or new.photographer_id is distinct from old.photographer_id then
      raise exception 'Propriétaire ou identifiant immuable';
    end if;
    if old.status='finished' then
      if (new.status,new.finished_at,new.access_expires_at) is distinct from
         (old.status,old.finished_at,old.access_expires_at) then
        raise exception 'Clôture définitive';
      end if;
      return new;
    end if;
    if new.status='finished' then new.finished_at:=clock_timestamp(); end if;
  end if;
  if new.status='finished' then
    new.access_expires_at:=new.finished_at+interval '168 hours';
  else
    new.finished_at:=null;
    new.access_expires_at:=null;
  end if;
  return new;
end;
$$;
create trigger v10_event_closure before insert or update on public.events
  for each row execute function public.v10_lock_event_closure();

create function public.v10_assert_event_active(target uuid) returns void
language plpgsql set search_path='' as $$
declare lifecycle text;
begin
  select status into lifecycle from public.events where id=target for share;
  if lifecycle is distinct from 'active' then raise exception 'Ajout impossible : événement terminé ou inaccessible'; end if;
end;
$$;
revoke all on function public.v10_assert_event_active(uuid) from public, anon;
grant execute on function public.v10_assert_event_active(uuid) to authenticated,service_role;

create function public.v10_guard_event_photo() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.event_id is distinct from old.event_id or new.storage_path is distinct from old.storage_path then
      raise exception 'Événement et original immuables';
    end if;
    if new.optimized_path is not distinct from old.optimized_path then return new; end if;
  end if;
  perform public.v10_assert_event_active(new.event_id);
  return new;
end;
$$;
create trigger v10_event_photo before insert or update on public.photos
  for each row execute function public.v10_guard_event_photo();

insert into storage.buckets(id,name,public) values
 ('event-photos','event-photos',false),('event-photos-optimized','event-photos-optimized',false)
 on conflict(id) do update set public=false;

create function public.v10_event_object_owner(bucket text, path text) returns boolean
language sql stable set search_path='' as $$
 select coalesce((select auth.jwt()->'app_metadata'->>'spontaneous_photographer')='true'
  and case when bucket='event-photos' then
   split_part(path,'/',1)='uploads' and split_part(path,'/',2)=(select auth.uid())::text
  else split_part(path,'/',1)=(select auth.uid())::text end,false);
$$;
create policy v10_event_storage_scope on storage.objects as restrictive to public
  using (bucket_id not in ('event-photos','event-photos-optimized') or public.v10_event_object_owner(bucket_id,name))
  with check (bucket_id not in ('event-photos','event-photos-optimized') or public.v10_event_object_owner(bucket_id,name));
create policy v10_event_storage_read on storage.objects for select to authenticated
  using (bucket_id in ('event-photos','event-photos-optimized') and public.v10_event_object_owner(bucket_id,name));
create policy v10_event_storage_import on storage.objects for insert to authenticated
  with check (bucket_id in ('event-photos','event-photos-optimized') and public.v10_event_object_owner(bucket_id,name));

create function public.v10_guard_event_upload() returns trigger
language plpgsql set search_path='' as $$
declare target uuid; owner_id text; segments text[];
begin
  if tg_op='UPDATE' then
    if old.bucket_id in ('event-photos','event-photos-optimized') and
       (old.bucket_id, old.name) is distinct from (new.bucket_id,new.name) then
      raise exception 'Déplacement de photo interdit';
    end if;
  end if;
  if new.bucket_id not in ('event-photos','event-photos-optimized') then return new; end if;
  segments:=string_to_array(new.name,'/');
  if new.bucket_id='event-photos' and cardinality(segments)=5 and segments[1]='uploads' and segments[3]='events' then
    owner_id:=segments[2]; target:=segments[4]::uuid;
  elsif new.bucket_id='event-photos-optimized' and cardinality(segments)=3 then
    owner_id:=segments[1]; target:=segments[2]::uuid;
  else raise exception 'Chemin événement invalide';
  end if;
  perform public.v10_assert_event_active(target);
  if not exists(select 1 from public.events where id=target and photographer_id::text=owner_id) then
    raise exception 'Propriétaire invalide';
  end if;
  return new;
end;
$$;
create trigger v10_event_upload before insert or update on storage.objects
  for each row execute function public.v10_guard_event_upload();

create table spontaneous_private.event_codes (
  event_id uuid primary key references public.events(id),
  code text unique not null check (code ~ '^[0-9]{6}$')
);
create table spontaneous_private.event_guest_sessions (
  token uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  expires_at timestamptz not null
);
create table spontaneous_private.event_guess_window (
  singleton boolean primary key default true check(singleton),
  resets_at timestamptz not null,
  failures integer not null
);
alter table spontaneous_private.event_codes enable row level security;
alter table spontaneous_private.event_guest_sessions enable row level security;
alter table spontaneous_private.event_guess_window enable row level security;
grant select,insert,update,delete on spontaneous_private.event_guest_sessions,spontaneous_private.event_guess_window to service_role;
grant select on spontaneous_private.event_codes to service_role;

create function public.v10_event_code(target uuid) returns text
language plpgsql security definer set search_path='' as $$
declare result text;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'spontaneous_photographer') is distinct from 'true'
     or not exists(select 1 from public.events where id=target and photographer_id=auth.uid()) then
    raise exception 'Accès photographe requis' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(708171,1);
  select code into result from spontaneous_private.event_codes where event_id=target;
  if result is not null then return result; end if;
  loop
    result:=substr(replace(gen_random_uuid()::text,'-',''),1,6);
    exit when result ~ '^[0-9]{6}$' and not exists(select 1 from spontaneous_private.event_codes where code=result);
  end loop;
  insert into spontaneous_private.event_codes(event_id,code) values(target,result);
  return result;
end;
$$;
revoke all on function public.v10_event_code(uuid) from public,anon,authenticated;
grant execute on function public.v10_event_code(uuid) to authenticated;

create function public.v10_event_guest_access(candidate text) returns jsonb
language plpgsql set search_path='' as $$
declare event public.events%rowtype; token uuid; instant timestamptz; attempts integer;
begin
  perform pg_advisory_xact_lock(708171,2);
  instant:=clock_timestamp();
  delete from spontaneous_private.event_guest_sessions where expires_at<=instant;
  select failures into attempts from spontaneous_private.event_guess_window where resets_at>instant;
  if coalesce(attempts,0)>=20 then return jsonb_build_object('blocked',true); end if;
  select e.* into event from public.events e join spontaneous_private.event_codes c on c.event_id=e.id where c.code=candidate;
  if not found then
    insert into spontaneous_private.event_guess_window(resets_at,failures) values(instant+interval '15 minutes',1)
    on conflict(singleton) do update set
      failures=case when event_guess_window.resets_at<=instant then 1 else event_guess_window.failures+1 end,
      resets_at=case when event_guess_window.resets_at<=instant then excluded.resets_at else event_guess_window.resets_at end;
    return jsonb_build_object('valid',false);
  end if;
  if event.status='finished' and (event.finished_at is null or event.finished_at+interval '168 hours'<=instant) then
    return jsonb_build_object('expired',true);
  end if;
  insert into spontaneous_private.event_guest_sessions(event_id,expires_at)
    values(event.id,least(instant+interval '2 hours',event.finished_at+interval '168 hours'))
    returning event_guest_sessions.token into token;
  return jsonb_build_object('valid',true,'guest_token',token,'event',
    jsonb_build_object('event_name',event.name,'access_expires_at',event.finished_at+interval '168 hours'));
end;
$$;

create function public.v10_event_guest_gallery(credential uuid, photo uuid, page integer) returns jsonb
language plpgsql set search_path='' as $$
declare event public.events%rowtype; session_ends timestamptz; instant timestamptz; result jsonb;
begin
  instant:=clock_timestamp();
  select e.* into event from public.events e
    join spontaneous_private.event_guest_sessions s on s.event_id=e.id where s.token=credential;
  if not found then return jsonb_build_object('valid',false); end if;
  if event.status='finished' and (event.finished_at is null or event.finished_at+interval '168 hours'<=instant) then
    return jsonb_build_object('expired',true);
  end if;
  select expires_at into session_ends from spontaneous_private.event_guest_sessions where token=credential;
  if session_ends is null or session_ends<=instant then return jsonb_build_object('valid',false); end if;
  select coalesce(jsonb_agg(row_data order by row_data.id),'[]'::jsonb) into result from (
    select p.id,p.optimized_path from public.photos p
    where p.event_id=event.id and p.status='published' and (photo is null or p.id=photo)
      and p.optimized_path=event.photographer_id||'/'||event.id||'/'||p.id||'.jpg'
    order by p.id offset (case when photo is null then greatest(0,least(page,10000))*12 else 0 end) limit 13
  ) row_data;
  return jsonb_build_object('valid',true,'access_expires_at',event.finished_at+interval '168 hours','photos',result);
end;
$$;
revoke all on function public.v10_event_guest_access(text),public.v10_event_guest_gallery(uuid,uuid,integer)
  from public,anon,authenticated;
grant execute on function public.v10_event_guest_access(text),public.v10_event_guest_gallery(uuid,uuid,integer) to service_role;
