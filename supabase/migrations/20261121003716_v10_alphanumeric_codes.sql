-- Keep the current daily PIN until the Paris date changes and preserve issued event codes.
alter table spontaneous_private.daily_access drop constraint daily_access_pin_check;
alter table spontaneous_private.daily_access add check (pin ~ '^[A-Z0-9]{4}$');
alter table spontaneous_private.event_codes drop constraint event_codes_code_check;
alter table spontaneous_private.event_codes add check (code ~ '^[A-Z0-9]{6}$');

create function spontaneous_private.unambiguous_code(size integer) returns text
language plpgsql set search_path='' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text := '';
  sample integer;
begin
  for i in 1..size loop
    -- The leading UUID byte is random. 256 is divisible by the alphabet size (32).
    sample := ('x'||substr(gen_random_uuid()::text,1,2))::bit(8)::integer;
    result := result || substr(alphabet,1+sample%length(alphabet),1);
  end loop;
  return result;
end;
$$;
revoke all on function spontaneous_private.unambiguous_code(integer) from public,anon,authenticated;
grant execute on function spontaneous_private.unambiguous_code(integer) to service_role;

create or replace function public.spontaneous_daily_access(candidate text, visitor_key text)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  entry spontaneous_private.daily_access%rowtype;
  attempt spontaneous_private.visitor_attempts%rowtype;
  current_time_utc timestamptz;
  today date;
  midnight timestamptz;
  next_pin text;
  valid_for_ms bigint;
begin
  current_time_utc := clock_timestamp();
  today := (current_time_utc at time zone 'Europe/Paris')::date;
  midnight := (today + 1)::timestamp at time zone 'Europe/Paris';

  select * into entry from spontaneous_private.daily_access where singleton;
  if entry.paris_day is distinct from today then
    perform pg_advisory_xact_lock(706901, 10);
    current_time_utc := clock_timestamp();
    today := (current_time_utc at time zone 'Europe/Paris')::date;
    midnight := (today + 1)::timestamp at time zone 'Europe/Paris';
    select * into entry from spontaneous_private.daily_access where singleton;
  end if;
  if entry.paris_day is distinct from today then
    loop
      next_pin := spontaneous_private.unambiguous_code(4);
      exit when next_pin is distinct from entry.pin;
    end loop;
    insert into spontaneous_private.daily_access (paris_day, pin) values (today, next_pin)
      on conflict (singleton) do update set paris_day = excluded.paris_day, pin = excluded.pin
      returning * into entry;
  end if;

  valid_for_ms := floor(extract(epoch from midnight - current_time_utc) * 1000);
  if candidate is null and visitor_key is null then
    return jsonb_build_object('pin', entry.pin, 'valid_for_ms', valid_for_ms);
  end if;
  if candidate is null or visitor_key is null or visitor_key !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into spontaneous_private.visitor_attempts (fingerprint, discard_at)
    values (visitor_key, current_time_utc + interval '15 minutes')
    on conflict (fingerprint) do update set fingerprint = excluded.fingerprint
    returning * into attempt;

  -- Remove expired fingerprints in bounded batches without waiting on other visitors.
  delete from spontaneous_private.visitor_attempts
    where fingerprint in (
      select fingerprint from spontaneous_private.visitor_attempts
      where discard_at <= current_time_utc and fingerprint <> visitor_key
      order by discard_at limit 16 for update skip locked
    );

  current_time_utc := clock_timestamp();
  -- A request that waited across midnight cannot validate against yesterday's PIN.
  if current_time_utc >= midnight then
    return jsonb_build_object('status', 'expired');
  end if;
  valid_for_ms := floor(extract(epoch from midnight - current_time_utc) * 1000);

  if attempt.blocked_until > current_time_utc then
    return jsonb_build_object('status', 'blocked',
      'retry_after', ceil(extract(epoch from attempt.blocked_until - current_time_utc)));
  end if;

  if candidate ~ '^[A-Z0-9]{4}$' and candidate = entry.pin then
    return jsonb_build_object('status', 'valid', 'valid_for_ms', valid_for_ms);
  end if;

  if attempt.window_until is null or attempt.window_until <= current_time_utc or attempt.blocked_until is not null then
    attempt.failures := 0;
    attempt.window_until := current_time_utc + interval '15 minutes';
    attempt.blocked_until := null;
  end if;

  attempt.failures := attempt.failures + 1;
  if attempt.failures = 5 then
    attempt.blocked_until := current_time_utc + interval '15 minutes';
  end if;
  update spontaneous_private.visitor_attempts
    set failures = attempt.failures, window_until = attempt.window_until, blocked_until = attempt.blocked_until,
      discard_at = coalesce(attempt.blocked_until, attempt.window_until)
    where fingerprint = visitor_key;

  if attempt.blocked_until is not null then
    return jsonb_build_object('status', 'blocked', 'retry_after', 900);
  end if;
  return jsonb_build_object('status', 'invalid');
end;
$$;

create or replace function public.v10_event_code(target uuid) returns text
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
    result:=spontaneous_private.unambiguous_code(6);
    exit when not exists(select 1 from spontaneous_private.event_codes where code=result);
  end loop;
  insert into spontaneous_private.event_codes(event_id,code) values(target,result);
  return result;
end;
$$;
