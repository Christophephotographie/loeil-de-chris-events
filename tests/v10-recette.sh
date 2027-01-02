#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export V10_TEST_CONTAINER="loeil-v10-recipe-$$"
docker run --detach --name "$V10_TEST_CONTAINER" --rm \
  --env POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
trap 'docker stop "$V10_TEST_CONTAINER" >/dev/null' EXIT

pg() {
  docker exec -i "$V10_TEST_CONTAINER" psql -XqAt -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 "$@"
}
for ((attempt=1; attempt<=30; attempt++)); do
  if pg -c 'select 1' >/dev/null 2>&1; then break; fi
  if ((attempt==30)); then
    docker logs "$V10_TEST_CONTAINER" >&2
    exit 1
  fi
  sleep 1
done
pg -c 'create database fresh'
pg -c 'create database upgrade'
pg -d fresh < tests/v10-postgres-fixture.sql
sed '/^create role /d' tests/v10-postgres-fixture.sql | pg -d upgrade
for migration in supabase/migrations/*.sql; do
  pg -d fresh < "$migration"
  case "$migration" in
    *20261120213744*|*20261120214702*|*20261121003716*|*20261122010500*|*20261122011300*|*20261206110000*|*20270102120000*) ;;
    *v10_storage_trigger_permissions.sql)
      pg -d upgrade -c 'grant select, update on public.events to supabase_storage_admin; alter function public.v10_assert_event_active(uuid) security definer'
      pg -d upgrade < "$migration" ;;
    *) pg -d upgrade < "$migration" ;;
  esac
done
pg -d upgrade <<'SQL'
select spontaneous_daily_access(null) is not null;
insert into public.spontaneous_photos (id,photographer_id,filename,taken_at)
values ('22000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000001','preserved.jpg',now());
create table public.recipe_daily_snapshot as
select paris_day,pin from spontaneous_private.daily_access;
SQL
pg -d upgrade < supabase/migrations/20261120213744_spontaneous_visitor_limits.sql
pg -d upgrade < supabase/migrations/20261120214702_purge_spontaneous_visitor_limits.sql
pg -d upgrade < supabase/migrations/20261121003716_v10_alphanumeric_codes.sql
pg -d upgrade < supabase/migrations/20261122010500_v10_diffusion_stop.sql
pg -d upgrade < supabase/migrations/20261122011300_v10_guard_event_file_deletion.sql
pg -d upgrade < supabase/migrations/20261206110000_v10_remember_event_guests.sql
pg -d upgrade < supabase/migrations/20270102120000_v11_contributor_access.sql
pg -d upgrade <<'SQL'
do $$ begin
 assert exists(select from public.spontaneous_photos where filename='preserved.jpg');
 assert exists(select from spontaneous_private.daily_access d join public.recipe_daily_snapshot s using (paris_day,pin));
end $$;
SQL
for database in fresh upgrade; do
pg -d "$database" <<'SQL'
begin;
do $$
declare old_pin text; next_pin text; visitor text := repeat('c',64);
begin
 assert to_regprocedure('public.spontaneous_daily_access(text)') is null;
 assert not has_function_privilege('anon','public.spontaneous_daily_access(text,text)','EXECUTE');
 assert not has_function_privilege('authenticated','public.purge_spontaneous_visitor_limits()','EXECUTE');
 assert (timestamptz '2026-01-01 22:59:59+00' at time zone 'Europe/Paris')::date = date '2026-01-01';
 assert (timestamptz '2026-01-01 23:00:00+00' at time zone 'Europe/Paris')::date = date '2026-01-02';
 assert (timestamptz '2026-07-01 21:59:59+00' at time zone 'Europe/Paris')::date = date '2026-07-01';
 assert (timestamptz '2026-07-01 22:00:00+00' at time zone 'Europe/Paris')::date = date '2026-07-02';
 assert (timestamptz '2026-03-28 22:59:59+00' at time zone 'Europe/Paris')::date = date '2026-03-28';
 assert (timestamptz '2026-03-28 23:00:00+00' at time zone 'Europe/Paris')::date = date '2026-03-29';
 assert (timestamptz '2026-10-25 21:59:59+00' at time zone 'Europe/Paris')::date = date '2026-10-25';
 assert (timestamptz '2026-10-25 23:00:00+00' at time zone 'Europe/Paris')::date = date '2026-10-26';
 assert ('2026-03-30'::timestamp at time zone 'Europe/Paris') - ('2026-03-29'::timestamp at time zone 'Europe/Paris') = interval '23 hours';
 assert ('2026-10-26'::timestamp at time zone 'Europe/Paris') - ('2026-10-25'::timestamp at time zone 'Europe/Paris') = interval '25 hours';
 old_pin := spontaneous_daily_access(null,null)->>'pin';
 update spontaneous_private.daily_access set paris_day = paris_day - 1;
 assert spontaneous_daily_access(old_pin,visitor)->>'status' = 'invalid';
 next_pin := spontaneous_daily_access(null,null)->>'pin';
 assert next_pin <> old_pin;
 assert next_pin ~ '^[A-HJ-NP-Z2-9]{4}$';
 assert spontaneous_daily_access(next_pin,visitor)->>'status' = 'valid';
end $$;
rollback;
SQL
done
for database in fresh upgrade; do
  pg -d "$database" < tests/v10-event-closure.sql
done
pg -d fresh < tests/v10-event-publication.sql
pg -d fresh < tests/v11-contributor-access.sql
echo 'Fresh install, upgrade, event closure, 720h, photo retention, timezone and RPC permissions OK'
node tests/v10-access.mjs
attempts=$(seq 10 | xargs -P 10 -I @ docker exec "$V10_TEST_CONTAINER" psql -XqAt -h 127.0.0.1 -U postgres -d fresh -v ON_ERROR_STOP=1 -c "select spontaneous_daily_access((select case when pin='0000' then '0001' else '0000' end from spontaneous_private.daily_access),repeat('9',64))->>'status'" | sort)
test "$(printf '%s\n' "$attempts" | awk '/^invalid$/{n++} END{print n+0}')" -eq 4
test "$(printf '%s\n' "$attempts" | awk '/^blocked$/{n++} END{print n+0}')" -eq 6
pg -d fresh <<'SQL'
update spontaneous_private.visitor_attempts set blocked_until = now() - interval '1 second' where fingerprint=repeat('9',64);
do $$ begin
 assert spontaneous_daily_access((select pin from spontaneous_private.daily_access),repeat('9',64))->>'status'='valid';
 assert spontaneous_daily_access((select case when pin='0000' then '0001' else '0000' end from spontaneous_private.daily_access),repeat('9',64))->>'status'='invalid';
 assert (select failures from spontaneous_private.visitor_attempts where fingerprint=repeat('9',64))=1;
end $$;
SQL
echo 'Ten simultaneous attempts, sixth attempt, expiry and reset OK'
