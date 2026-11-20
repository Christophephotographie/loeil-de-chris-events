drop function public.spontaneous_daily_access(text);

alter table spontaneous_private.daily_access
  drop column failures, drop column window_until, drop column blocked_until;

create table spontaneous_private.visitor_attempts (
  fingerprint text primary key check (fingerprint ~ '^[0-9a-f]{64}$'),
  failures integer not null default 0 check (failures between 0 and 5),
  window_until timestamptz,
  blocked_until timestamptz,
  discard_at timestamptz not null
);
create index spontaneous_visitor_discard_idx on spontaneous_private.visitor_attempts (discard_at);
alter table spontaneous_private.visitor_attempts enable row level security;
revoke all on spontaneous_private.visitor_attempts from public, anon, authenticated;
grant select, insert, update, delete on spontaneous_private.visitor_attempts to service_role;

create function public.spontaneous_daily_access(candidate text, visitor_key text)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  entry spontaneous_private.daily_access%rowtype;
  attempt spontaneous_private.visitor_attempts%rowtype;
  current_time_utc timestamptz;
  today date;
  midnight timestamptz;
  sample integer;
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
      -- UUID v4 starts with random bits. Rejection sampling avoids modulo bias.
      sample := ('x' || substr(gen_random_uuid()::text, 1, 4))::bit(16)::integer;
      next_pin := lpad((sample % 10000)::text, 4, '0');
      exit when sample < 60000 and next_pin is distinct from entry.pin;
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

  if candidate ~ '^[0-9]{4}$' and candidate = entry.pin then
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
revoke all on function public.spontaneous_daily_access(text, text) from public, anon, authenticated;
grant execute on function public.spontaneous_daily_access(text, text) to service_role;
