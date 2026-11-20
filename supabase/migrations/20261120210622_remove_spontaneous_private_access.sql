-- Clean up isolated databases that applied the first V10 migration.
drop function if exists public.spontaneous_available(uuid, uuid);
drop index if exists public.spontaneous_photos_published_gallery;
alter table public.spontaneous_photos drop column if exists gallery_code;
revoke select on public.spontaneous_photos from service_role;
