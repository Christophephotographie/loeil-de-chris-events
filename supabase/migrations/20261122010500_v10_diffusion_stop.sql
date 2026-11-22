create table spontaneous_private.diffusion (
  singleton boolean primary key default true check (singleton),
  suspended boolean not null default false
);
insert into spontaneous_private.diffusion default values;

create function public.v10_diffusion_state() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select suspended from spontaneous_private.diffusion where singleton),true)
$$;
revoke all on function public.v10_diffusion_state() from public;
grant execute on function public.v10_diffusion_state() to anon, authenticated, service_role;

create function public.v10_set_diffusion(pause boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not public.v10_photographer_session_active()
    or (auth.jwt()->'app_metadata'->>'spontaneous_photographer') is distinct from 'true' then
    raise exception 'Accès photographe requis' using errcode='42501';
  end if;
  update spontaneous_private.diffusion set suspended=pause where singleton;
  if not found then raise exception 'État de diffusion indisponible'; end if;
  return pause;
end
$$;
revoke all on function public.v10_set_diffusion(boolean) from public, anon, authenticated;
grant execute on function public.v10_set_diffusion(boolean) to authenticated;

alter function public.v10_event_guest_access(text) set schema spontaneous_private;
alter function public.v10_event_guest_gallery(uuid,uuid,integer) set schema spontaneous_private;
alter function public.spontaneous_daily_access(text,text) set schema spontaneous_private;

create function public.v10_event_guest_access(candidate text) returns jsonb
language plpgsql set search_path='' as $$
begin
  if public.v10_diffusion_state() then return jsonb_build_object('suspended',true); end if;
  return spontaneous_private.v10_event_guest_access(candidate);
end
$$;
create function public.v10_event_guest_gallery(credential uuid, photo uuid, page integer) returns jsonb
language plpgsql set search_path='' as $$
begin
  if public.v10_diffusion_state() then return jsonb_build_object('suspended',true); end if;
  return spontaneous_private.v10_event_guest_gallery(credential,photo,page);
end
$$;
create function public.spontaneous_daily_access(candidate text, visitor_key text) returns jsonb
language plpgsql set search_path='' as $$
begin
  if candidate is not null and public.v10_diffusion_state() then return jsonb_build_object('status','suspended'); end if;
  return spontaneous_private.spontaneous_daily_access(candidate,visitor_key);
end
$$;
revoke all on function public.v10_event_guest_access(text),public.v10_event_guest_gallery(uuid,uuid,integer),
  public.spontaneous_daily_access(text,text) from public,anon,authenticated;
grant execute on function public.v10_event_guest_access(text),public.v10_event_guest_gallery(uuid,uuid,integer),
  public.spontaneous_daily_access(text,text) to service_role;

-- Guests receive streamed JPEGs from the checked Edge function, never Storage URLs.
update storage.buckets set public=false
where id in ('event-photos','event-photos-optimized','spontaneous-originals','spontaneous-downloads');
create policy v10_no_anon_photo_objects on storage.objects as restrictive for select to anon
  using (bucket_id not in ('event-photos','event-photos-optimized','spontaneous-originals','spontaneous-downloads'));

-- Require withdrawal before the photographer can remove tracked event files or their row.
grant delete on public.photos to authenticated;
create policy v10_delete_withdrawn_event_photo on public.photos as restrictive for delete to authenticated
  using (status='withdrawn');
create policy v10_delete_event_objects on storage.objects for delete to authenticated
  using (bucket_id in ('event-photos','event-photos-optimized') and exists (
    select 1 from public.photos p where p.status='withdrawn' and case bucket_id
      when 'event-photos' then p.storage_path=storage.objects.name
      else p.optimized_path=storage.objects.name end
  ));
