create schema spontaneous_private;
revoke all on schema spontaneous_private from public, anon, authenticated;
grant usage on schema spontaneous_private to service_role;

create table spontaneous_private.daily_access (
  singleton boolean primary key default true check (singleton),
  paris_day date not null,
  pin text not null check (pin ~ '^[0-9]{4}$'),
  failures integer not null default 0 check (failures between 0 and 5),
  window_until timestamptz,
  blocked_until timestamptz
);
alter table spontaneous_private.daily_access enable row level security;
revoke all on spontaneous_private.daily_access from public, anon, authenticated;
grant select, insert, update on spontaneous_private.daily_access to service_role;

-- Only the Edge function's server role can call this RPC. NULL is the
-- photographer read, which the Edge function authenticates separately.
create function public.spontaneous_daily_access(candidate text)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  entry spontaneous_private.daily_access%rowtype;
  current_time_utc timestamptz;
  today date;
  midnight timestamptz;
  sample integer;
  next_pin text;
  valid_for_ms bigint;
begin
  -- Serialize rotation and attempts, including initialization and concurrent guesses.
  perform pg_advisory_xact_lock(706901, 10);
  current_time_utc := clock_timestamp();
  today := (current_time_utc at time zone 'Europe/Paris')::date;
  midnight := (today + 1)::timestamp at time zone 'Europe/Paris';
  valid_for_ms := floor(extract(epoch from midnight - current_time_utc) * 1000);

  select * into entry from spontaneous_private.daily_access where singleton;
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

  if candidate is null then
    return jsonb_build_object('pin', entry.pin, 'valid_for_ms', valid_for_ms);
  end if;

  if entry.blocked_until > current_time_utc then
    return jsonb_build_object('status', 'blocked',
      'retry_after', ceil(extract(epoch from entry.blocked_until - current_time_utc)));
  end if;

  if candidate ~ '^[0-9]{4}$' and candidate = entry.pin then
    return jsonb_build_object('status', 'valid', 'valid_for_ms', valid_for_ms);
  end if;

  if entry.window_until is null or entry.window_until <= current_time_utc or entry.blocked_until is not null then
    entry.failures := 0;
    entry.window_until := current_time_utc + interval '15 minutes';
    entry.blocked_until := null;
  end if;

  entry.failures := entry.failures + 1;
  if entry.failures = 5 then
    entry.blocked_until := current_time_utc + interval '15 minutes';
  end if;
  update spontaneous_private.daily_access
    set failures = entry.failures, window_until = entry.window_until, blocked_until = entry.blocked_until
    where singleton;

  if entry.blocked_until is not null then
    return jsonb_build_object('status', 'blocked', 'retry_after', 900);
  end if;
  return jsonb_build_object('status', 'invalid');
end;
$$;
revoke all on function public.spontaneous_daily_access(text) from public, anon, authenticated;
grant execute on function public.spontaneous_daily_access(text) to service_role;
