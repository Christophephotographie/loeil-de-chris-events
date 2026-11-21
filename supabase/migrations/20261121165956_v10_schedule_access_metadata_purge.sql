do $migration$
begin
  -- The standalone PostgreSQL recipe image has no pg_cron package.
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule(
      'v10-purge-access-metadata',
      '* * * * *',
      $job$
        select public.purge_spontaneous_visitor_limits();
        delete from spontaneous_private.event_guest_sessions
        where expires_at <= statement_timestamp();
      $job$
    );
  end if;
end;
$migration$;
