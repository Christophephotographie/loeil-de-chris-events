create or replace function public.v10_lock_event_closure() returns trigger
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
    new.access_expires_at:=new.finished_at+interval '720 hours';
  else
    new.finished_at:=null;
    new.access_expires_at:=null;
  end if;
  return new;
end;
$$;
-- Extend galleries still available at rollout, without reopening expired galleries.
alter table public.events disable trigger v10_event_closure;
update public.events set access_expires_at=finished_at+interval '720 hours'
where status='finished' and access_expires_at>statement_timestamp();
alter table public.events enable trigger v10_event_closure;

-- Close the storage lifetime of durable sessions when the event closes.
create function spontaneous_private.v10_expire_guest_sessions_on_closure() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update spontaneous_private.event_guest_sessions
  set expires_at=least(expires_at,new.access_expires_at)
  where event_id=new.id;
  return new;
end;
$$;
revoke all on function spontaneous_private.v10_expire_guest_sessions_on_closure() from public,anon,authenticated;
create trigger v10_expire_guest_sessions_on_closure after update of status on public.events
  for each row when (old.status='active' and new.status='finished')
  execute function spontaneous_private.v10_expire_guest_sessions_on_closure();

create or replace function spontaneous_private.v10_event_guest_access(candidate text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare event public.events%rowtype; token uuid; instant timestamptz; attempts integer;
begin
  perform pg_advisory_xact_lock(708171,2);
  instant:=clock_timestamp();
  select failures into attempts from spontaneous_private.event_guess_window where resets_at>instant;
  if coalesce(attempts,0)>=20 then return jsonb_build_object('blocked',true); end if;
  select e.* into event from public.events e join spontaneous_private.event_codes c on c.event_id=e.id where c.code=candidate for share of e;
  if not found then
    insert into spontaneous_private.event_guess_window(resets_at,failures) values(instant+interval '15 minutes',1)
    on conflict(singleton) do update set
      failures=case when event_guess_window.resets_at<=instant then 1 else event_guess_window.failures+1 end,
      resets_at=case when event_guess_window.resets_at<=instant then excluded.resets_at else event_guess_window.resets_at end;
    return jsonb_build_object('valid',false);
  end if;
  if event.status='finished' and (event.access_expires_at is null or event.access_expires_at<=instant) then
    return jsonb_build_object('expired',true);
  end if;
  insert into spontaneous_private.event_guest_sessions(event_id,expires_at)
    values(event.id,coalesce(event.access_expires_at,'infinity'::timestamptz))
    returning event_guest_sessions.token into token;
  return jsonb_build_object('valid',true,'guest_token',token,'event',
    jsonb_build_object('id',event.id,'event_name',event.name,'access_expires_at',event.access_expires_at));
end;
$$;

create or replace function spontaneous_private.v10_event_guest_gallery(credential uuid, photo uuid, page integer) returns jsonb
language plpgsql set search_path='' as $$
declare event public.events%rowtype; session_ends timestamptz; instant timestamptz; result jsonb;
begin
  instant:=clock_timestamp();
  select e.* into event from public.events e
    join spontaneous_private.event_guest_sessions s on s.event_id=e.id where s.token=credential;
  if not found then return jsonb_build_object('valid',false); end if;
  if event.status='finished' and (event.access_expires_at is null or event.access_expires_at<=instant) then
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
  return jsonb_build_object('valid',true,'event_id',event.id,'event_name',event.name,'access_expires_at',event.access_expires_at,'photos',result);
end;
$$;

create table spontaneous_private.event_guest_transfers (
  credential uuid primary key references spontaneous_private.event_guest_sessions(token) on delete cascade,
  ticket uuid unique not null default gen_random_uuid(),
  expires_at timestamptz not null default clock_timestamp()+interval '10 minutes'
);
alter table spontaneous_private.event_guest_transfers enable row level security;

create function public.v10_event_guest_transfer(source_credential uuid, transfer_ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare source_token uuid; target public.events%rowtype; new_token uuid; new_ticket uuid;
begin
  if public.v10_diffusion_state() then return jsonb_build_object('suspended',true); end if;
  if (source_credential is null)=(transfer_ticket is null) then return jsonb_build_object('valid',false); end if;
  if source_credential is not null then
    if not coalesce((public.v10_event_guest_gallery(source_credential,null,0)->>'valid')::boolean,false)
      then return jsonb_build_object('valid',false); end if;
    insert into spontaneous_private.event_guest_transfers as transfers (credential)
      values (source_credential)
      on conflict (credential) do update set ticket=excluded.ticket, expires_at=excluded.expires_at
      returning transfers.ticket into new_ticket;
    return jsonb_build_object('valid',true,'ticket',new_ticket);
  end if;
  delete from spontaneous_private.event_guest_transfers t
    where t.ticket=transfer_ticket and t.expires_at>clock_timestamp()
    returning t.credential into source_token;
  select e.* into target from public.events e join spontaneous_private.event_guest_sessions s on s.event_id=e.id
    where s.token=source_token and s.expires_at>clock_timestamp() for share of e;
  if not found or (target.status='finished' and
      (target.access_expires_at is null or target.access_expires_at<=clock_timestamp())) then
    return jsonb_build_object('valid',false);
  end if;
  insert into spontaneous_private.event_guest_sessions(event_id,expires_at)
    values(target.id,coalesce(target.access_expires_at,'infinity'::timestamptz))
    returning token into new_token;
  return jsonb_build_object('valid',true,'guest_token',new_token,'event',
    jsonb_build_object('id',target.id,'event_name',target.name,'access_expires_at',target.access_expires_at));
end;
$$;
revoke all on function public.v10_event_guest_transfer(uuid,uuid) from public,anon,authenticated;
grant execute on function public.v10_event_guest_transfer(uuid,uuid) to service_role;

create index v10_event_guest_sessions_event on spontaneous_private.event_guest_sessions(event_id);
create index v10_event_guest_sessions_expiry on spontaneous_private.event_guest_sessions(expires_at);
create index v10_event_guest_transfers_expiry on spontaneous_private.event_guest_transfers(expires_at);
do $migration$
begin
  if exists (select 1 from pg_available_extensions where name='pg_cron') then
    perform cron.schedule(
      'v10-purge-access-metadata','* * * * *',
      $job$
        select public.purge_spontaneous_visitor_limits();
        delete from spontaneous_private.event_guest_sessions where expires_at<=statement_timestamp();
        delete from spontaneous_private.event_guest_transfers where expires_at<=statement_timestamp();
      $job$
    );
  end if;
end;
$migration$;
