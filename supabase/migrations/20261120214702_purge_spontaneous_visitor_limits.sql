create function public.purge_spontaneous_visitor_limits()
returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  purged bigint;
begin
  delete from spontaneous_private.visitor_attempts where discard_at <= statement_timestamp();
  get diagnostics purged = row_count;
  return purged;
end;
$$;
revoke all on function public.purge_spontaneous_visitor_limits() from public, anon, authenticated;
grant execute on function public.purge_spontaneous_visitor_limits() to service_role;
