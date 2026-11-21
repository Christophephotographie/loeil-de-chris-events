-- Storage may run its object trigger before applying the caller's row policies.
-- Scope elevated permissions to the trigger and combine ownership with the lock.
create or replace function public.v10_guard_event_upload() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid; owner_id text; segments text[]; lifecycle text;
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
  select status into lifecycle from public.events
    where id=target and photographer_id::text=owner_id for share;
  if lifecycle is distinct from 'active' then
    raise exception 'Ajout impossible : événement terminé ou inaccessible';
  end if;
  return new;
end;
$$;
revoke all on function public.v10_guard_event_upload() from public, anon, authenticated, service_role;
alter function public.v10_assert_event_active(uuid) security invoker;

-- Reconcile the final permission state of the hosted V10, including upgraded databases.
do $$
begin
  if exists(select 1 from pg_roles where rolname='supabase_storage_admin') then
    revoke select, update on public.events from supabase_storage_admin;
  end if;
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
