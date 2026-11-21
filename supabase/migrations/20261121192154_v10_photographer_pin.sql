create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to service_role;

create table spontaneous_private.photographer_pin (
  singleton boolean primary key default true check (singleton),
  photographer_id uuid not null references auth.users(id) on delete cascade,
  pin_hash text not null,
  failed_attempts integer not null default 0,
  window_ends timestamptz
);
create table spontaneous_private.photographer_sessions (
  id uuid primary key,
  photographer_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
grant select, update on spontaneous_private.photographer_pin to service_role;
grant select, insert, delete on spontaneous_private.photographer_sessions to service_role;

create function public.v10_check_photographer_pin(candidate text) returns jsonb
language plpgsql set search_path='' as $$
declare
  config spontaneous_private.photographer_pin%rowtype;
  instant timestamptz;
begin
  if candidate is null or candidate !~ '^[0-9]{6}$' then
    return jsonb_build_object('status','invalid');
  end if;
  select * into config from spontaneous_private.photographer_pin where singleton for update;
  if not found then return jsonb_build_object('status','unconfigured'); end if;
  instant:=clock_timestamp();
  if config.window_ends is null or config.window_ends<=instant then
    config.failed_attempts:=0;
    config.window_ends:=instant+interval '15 minutes';
  end if;
  if config.failed_attempts>=5 then
    return jsonb_build_object('status','blocked','retry_after',ceil(extract(epoch from config.window_ends-instant)));
  end if;
  if extensions.crypt(candidate,config.pin_hash)=config.pin_hash then
    update spontaneous_private.photographer_pin set failed_attempts=0,window_ends=null where singleton;
    return jsonb_build_object('status','valid','photographer_id',config.photographer_id);
  end if;
  config.failed_attempts:=config.failed_attempts+1;
  update spontaneous_private.photographer_pin
    set failed_attempts=config.failed_attempts,window_ends=config.window_ends where singleton;
  if config.failed_attempts>=5 then
    return jsonb_build_object('status','blocked','retry_after',ceil(extract(epoch from config.window_ends-instant)));
  end if;
  return jsonb_build_object('status','invalid');
end;
$$;

create function public.v10_manage_photographer_session(action text, session_id uuid, owner_id uuid) returns boolean
language plpgsql set search_path='' as $$
begin
  if action='open' then
    delete from spontaneous_private.photographer_sessions where expires_at<=statement_timestamp();
    insert into spontaneous_private.photographer_sessions(id,photographer_id,expires_at)
      values(session_id,owner_id,statement_timestamp()+interval '15 minutes');
    return true;
  elsif action='close' then
    delete from spontaneous_private.photographer_sessions where id=session_id and photographer_id=owner_id;
    return true;
  elsif action='check' then
    return exists(select 1 from spontaneous_private.photographer_sessions
      where id=session_id and photographer_id=owner_id and expires_at>statement_timestamp());
  end if;
  return false;
end;
$$;
revoke all on function public.v10_check_photographer_pin(text),public.v10_manage_photographer_session(text,uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.v10_check_photographer_pin(text),public.v10_manage_photographer_session(text,uuid,uuid)
  to service_role;

create function public.v10_photographer_session_active() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from spontaneous_private.photographer_sessions s
    where s.id::text=(select auth.jwt()->>'session_id') and s.photographer_id=(select auth.uid())
      and s.expires_at>statement_timestamp());
$$;
revoke all on function public.v10_photographer_session_active() from public,anon;
grant execute on function public.v10_photographer_session_active() to authenticated;

create policy v10_photographer_session on public.events as restrictive for all to authenticated
  using ((select public.v10_photographer_session_active())) with check ((select public.v10_photographer_session_active()));
create policy v10_photographer_session on public.photos as restrictive for all to authenticated
  using ((select public.v10_photographer_session_active())) with check ((select public.v10_photographer_session_active()));
create policy v10_photographer_session on public.spontaneous_photos as restrictive for all to authenticated
  using ((select public.v10_photographer_session_active())) with check ((select public.v10_photographer_session_active()));
create policy v10_photographer_session on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('event-photos','event-photos-optimized','spontaneous-originals','spontaneous-downloads')
    or (select public.v10_photographer_session_active()))
  with check (bucket_id not in ('event-photos','event-photos-optimized','spontaneous-originals','spontaneous-downloads')
    or (select public.v10_photographer_session_active()));
create or replace function public.v10_event_code(target uuid) returns text
language plpgsql security definer set search_path='' as $$
declare result text;
begin
  if not public.v10_photographer_session_active() or (auth.jwt()->'app_metadata'->>'spontaneous_photographer') is distinct from 'true'
     or not exists(select 1 from public.events where id=target and photographer_id=auth.uid()) then
    raise exception 'Accès photographe requis' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(708171,1);
  select code into result from spontaneous_private.event_codes where event_id=target;
  if result is not null then return result; end if;
  loop
    result:=spontaneous_private.unambiguous_code(6);
    exit when not exists(select 1 from spontaneous_private.event_codes where code=result);
  end loop;
  insert into spontaneous_private.event_codes(event_id,code) values(target,result);
  return result;
end;
$$;
