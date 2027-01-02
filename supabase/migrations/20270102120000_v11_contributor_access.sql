alter table public.events add column contributions_enabled boolean not null default false;

create schema contributor_private;
revoke all on schema contributor_private from public, anon, authenticated;

create table contributor_private.contributors (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  first_name text not null check (length(btrim(first_name)) between 1 and 80),
  last_name text not null check (length(btrim(last_name)) between 1 and 80),
  code_digest text not null unique check (code_digest ~ '^[0-9a-f]{64}$'),
  permission text not null check (permission in ('direct', 'review')),
  status text not null default 'active' check (status in ('active', 'suspended', 'revoked')),
  created_at timestamptz not null default now()
);
create index contributors_event on contributor_private.contributors(event_id);
alter table contributor_private.contributors enable row level security;

create table contributor_private.sessions (
  token_digest text primary key check (token_digest ~ '^[0-9a-f]{64}$'),
  contributor_id uuid not null references contributor_private.contributors(id) on delete cascade,
  expires_at timestamptz not null
);
create index contributor_sessions_owner on contributor_private.sessions(contributor_id);
alter table contributor_private.sessions enable row level security;

create table contributor_private.attempts (
  scope text primary key,
  window_started timestamptz not null,
  total integer not null check (total > 0)
);
alter table contributor_private.attempts enable row level security;

create table contributor_private.audit (
  id bigint generated always as identity primary key,
  event_id uuid not null,
  contributor_id uuid not null,
  action text not null check (action in ('created','permissions','active','suspended','revoked')),
  owner_id uuid not null,
  occurred_at timestamptz not null default now()
);
alter table contributor_private.audit enable row level security;

-- A verified owner JWT is required even if called directly over the Data API.
create function public.v11_update_contributor(
  event_key uuid, contributor_key uuid, given_name text, family_name text,
  digest text, rights text, lifecycle text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  action_name text;
begin
  if not public.v10_photographer_session_active() or
     (auth.jwt()->'app_metadata'->>'spontaneous_photographer') is distinct from 'true'
  then raise exception 'Accès photographe requis' using errcode = '42501'; end if;

  perform 1 from public.events
    where id = event_key and photographer_id = auth.uid() and status = 'active' for update;
  if not found then raise exception 'Événement inaccessible ou terminé' using errcode = '42501'; end if;

  if contributor_key is null then
    insert into contributor_private.contributors(event_id, first_name, last_name, code_digest, permission)
      values(event_key, btrim(given_name), btrim(family_name), digest, rights)
      returning id into target;
    action_name := 'created';
  else
    update contributor_private.contributors
      set permission = coalesce(rights, permission), status = coalesce(lifecycle, status)
      where id = contributor_key and event_id = event_key and status <> 'revoked'
      returning id into target;
    if not found then raise exception 'Contributeur inaccessible ou révoqué' using errcode = '42501'; end if;
    if lifecycle in ('suspended', 'revoked') then
      delete from contributor_private.sessions where contributor_id = target;
    end if;
    action_name := coalesce(lifecycle, 'permissions');
  end if;
  insert into contributor_private.audit(event_id, contributor_id, action, owner_id)
    values(event_key, target, action_name, auth.uid());
  return target;
end;
$$;
revoke all on function public.v11_update_contributor(uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.v11_update_contributor(uuid,uuid,text,text,text,text,text) to authenticated;

create function public.v11_enable_contributions(event_key uuid, enabled boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.v10_photographer_session_active() or
     (auth.jwt()->'app_metadata'->>'spontaneous_photographer') is distinct from 'true'
  then raise exception 'Accès photographe requis' using errcode = '42501'; end if;

  update public.events set contributions_enabled = enabled
    where id = event_key and photographer_id = auth.uid() and status = 'active';
  if not found then raise exception 'Événement inaccessible ou terminé' using errcode = '42501'; end if;
  return enabled;
end;
$$;
revoke all on function public.v11_enable_contributions(uuid,boolean) from public,anon,authenticated;
grant execute on function public.v11_enable_contributions(uuid,boolean) to authenticated;

create function contributor_private.invalidate_event_sessions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from contributor_private.sessions s using contributor_private.contributors c
    where s.contributor_id = c.id and c.event_id = new.id;
  return new;
end;
$$;
revoke all on function contributor_private.invalidate_event_sessions() from public,anon,authenticated;
create trigger v11_invalidate_event_sessions after update of status, contributions_enabled on public.events
  for each row when (
    (old.status = 'active' and new.status = 'finished') or
    (old.contributions_enabled and not new.contributions_enabled)
  ) execute function contributor_private.invalidate_event_sessions();

-- Called by the server only. Digests are computed with a deployment-specific
-- secret before the RPC. Visitor scope comes from the trusted ingress.
create function public.v11_contributor_login(digest text, session_digest text, visitor_scope text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  attempts integer;
  scope_key text;
  instant timestamptz := clock_timestamp();
  event_key uuid;
  contributor_key uuid;
begin
  if digest is null or digest !~ '^[0-9a-f]{64}$' or
     session_digest is null or session_digest !~ '^[0-9a-f]{64}$' or
     visitor_scope is null or visitor_scope !~ '^[0-9a-f]{64}$'
  then return false; end if;
  foreach scope_key in array array['global', visitor_scope] loop
    insert into contributor_private.attempts as a(scope, window_started, total)
      values(scope_key, instant, 1)
      on conflict (scope) do update set
        window_started = case when a.window_started <= instant - interval '15 minutes' then instant else a.window_started end,
        total = case when a.window_started <= instant - interval '15 minutes' then 1 else least(a.total+1, 1001) end
      returning total into attempts;
    if attempts > (case when scope_key = 'global' then 1000 else 8 end) then return false; end if;
  end loop;

  select c.event_id into event_key from contributor_private.contributors c where c.code_digest = digest;
  if not found then return false; end if;
  perform 1 from public.events where id = event_key and status = 'active' and contributions_enabled for share;
  if not found then return false; end if;
  select c.id into contributor_key from contributor_private.contributors c
    where c.event_id = event_key and c.code_digest = digest and c.status = 'active' for share;
  if not found then return false; end if;
  insert into contributor_private.sessions values(session_digest, contributor_key, instant + interval '12 hours');
  return true;
end;
$$;
revoke all on function public.v11_contributor_login(text,text,text) from public,anon,authenticated;
grant execute on function public.v11_contributor_login(text,text,text) to service_role;

create function public.v11_contributor_session(session_digest text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'event_id', e.id, 'event_name', e.name,
    'first_name', c.first_name, 'last_name', c.last_name, 'permission', c.permission)
  from contributor_private.sessions s
  join contributor_private.contributors c on c.id = s.contributor_id
  join public.events e on e.id = c.event_id
  where s.token_digest = session_digest and s.expires_at > statement_timestamp()
    and c.status = 'active' and e.status = 'active' and e.contributions_enabled;
$$;
revoke all on function public.v11_contributor_session(text) from public,anon,authenticated;
grant execute on function public.v11_contributor_session(text) to service_role;

create function public.v11_contributor_logout(session_digest text) returns void
language sql security definer set search_path = '' as $$
  delete from contributor_private.sessions where token_digest = session_digest;
$$;
revoke all on function public.v11_contributor_logout(text) from public,anon,authenticated;
grant execute on function public.v11_contributor_logout(text) to service_role;

revoke all on all tables in schema contributor_private from public,anon,authenticated;

create function public.v11_list_contributors(event_key uuid)
returns table(id uuid, first_name text, last_name text, permission text, status text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.first_name, c.last_name, c.permission, c.status
  from contributor_private.contributors c join public.events e on e.id = c.event_id
  where e.id = event_key and e.photographer_id = (select auth.uid())
    and (select public.v10_photographer_session_active())
    and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
  order by c.last_name, c.first_name, c.id;
$$;
revoke all on function public.v11_list_contributors(uuid) from public,anon,authenticated;
grant execute on function public.v11_list_contributors(uuid) to authenticated;
