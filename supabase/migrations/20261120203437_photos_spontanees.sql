create table public.spontaneous_photos (
  id uuid primary key,
  photographer_id uuid not null references auth.users(id),
  gallery_code uuid not null,
  filename text not null check (char_length(filename) between 1 and 255),
  taken_at timestamptz not null,
  created_at timestamptz not null default statement_timestamp(),
  status text not null default 'staging'
    check (status in ('staging', 'draft', 'published', 'withdrawn', 'deleting')),
  check (isfinite(taken_at) and taken_at <= created_at)
);

create index spontaneous_photos_owner_created
  on public.spontaneous_photos (photographer_id, created_at desc, id);
create index spontaneous_photos_published_gallery
  on public.spontaneous_photos (gallery_code, taken_at desc, id)
  where status = 'published';

alter table public.spontaneous_photos enable row level security;
revoke all on public.spontaneous_photos from public, anon, authenticated;
grant select, delete on public.spontaneous_photos to authenticated;
grant insert (id, photographer_id, gallery_code, filename, taken_at),
  update (status) on public.spontaneous_photos to authenticated;
grant select on public.spontaneous_photos to service_role;

create policy spontaneous_owner_read on public.spontaneous_photos
  for select to authenticated using (
    photographer_id = (select auth.uid())
    and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
  );
create policy spontaneous_owner_insert on public.spontaneous_photos
  for insert to authenticated with check (
    photographer_id = (select auth.uid())
    and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
  );
create policy spontaneous_owner_update on public.spontaneous_photos
  for update to authenticated using (
    photographer_id = (select auth.uid())
    and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
  ) with check (
    photographer_id = (select auth.uid())
    and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
  );
create policy spontaneous_owner_delete on public.spontaneous_photos
  for delete to authenticated using (
    status = 'deleting'
    and photographer_id = (select auth.uid())
    and (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
    and not exists (
      select 1 from storage.objects o
      where (o.bucket_id = 'spontaneous-originals' and o.name = spontaneous_photos.photographer_id::text || '/' || spontaneous_photos.id::text)
         or (o.bucket_id = 'spontaneous-downloads' and o.name = spontaneous_photos.photographer_id::text || '/' || spontaneous_photos.id::text || '.jpg')
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('spontaneous-originals', 'spontaneous-originals', false, 52428800, array['image/jpeg','image/png','image/webp']),
  ('spontaneous-downloads', 'spontaneous-downloads', false, 10485760, array['image/jpeg']);

-- Restrictive policies also protect the two new buckets if another policy is broad.
create policy spontaneous_storage_scope on storage.objects as restrictive
  for all to public
  using (
    bucket_id not in ('spontaneous-originals', 'spontaneous-downloads')
    or (
      (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
      and split_part(name, '/', 1) = (select auth.uid())::text
    )
  )
  with check (
    bucket_id not in ('spontaneous-originals', 'spontaneous-downloads')
    or (
      (select auth.jwt()->'app_metadata'->>'spontaneous_photographer') = 'true'
      and split_part(name, '/', 1) = (select auth.uid())::text
    )
  );

create policy spontaneous_storage_read on storage.objects for select to authenticated
  using (bucket_id in ('spontaneous-originals', 'spontaneous-downloads'));
create policy spontaneous_storage_insert_guard on storage.objects as restrictive
  for insert to authenticated with check (
    bucket_id not in ('spontaneous-originals', 'spontaneous-downloads')
    or exists (
      select 1 from public.spontaneous_photos p
      where p.photographer_id = (select auth.uid()) and p.status = 'staging'
        and name = p.photographer_id::text || '/' || p.id::text
          || case when bucket_id = 'spontaneous-downloads' then '.jpg' else '' end
    )
  );
create policy spontaneous_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('spontaneous-originals', 'spontaneous-downloads'));
create policy spontaneous_storage_immutable on storage.objects as restrictive
  for update to public using (bucket_id not in ('spontaneous-originals', 'spontaneous-downloads'))
  with check (bucket_id not in ('spontaneous-originals', 'spontaneous-downloads'));
create policy spontaneous_storage_delete_guard on storage.objects as restrictive
  for delete to authenticated using (
    bucket_id not in ('spontaneous-originals', 'spontaneous-downloads')
    or exists (
      select 1 from public.spontaneous_photos p
      where p.photographer_id = (select auth.uid()) and p.status = 'deleting'
        and name = p.photographer_id::text || '/' || p.id::text
          || case when bucket_id = 'spontaneous-downloads' then '.jpg' else '' end
    )
  );
create policy spontaneous_storage_delete on storage.objects for delete to authenticated
  using (bucket_id in ('spontaneous-originals', 'spontaneous-downloads'));

create function public.spontaneous_validate_transition() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not (
    (old.status = 'staging' and new.status = 'draft')
    or (old.status in ('draft', 'withdrawn') and new.status = 'published')
    or (old.status = 'published' and new.status = 'withdrawn')
    or (old.status <> 'deleting' and new.status = 'deleting')
  ) then
    raise exception 'Transition de publication interdite';
  end if;
  if new.status = 'published' and new.taken_at <= statement_timestamp() - interval '24 hours' then
    raise exception 'La photo a expiré';
  end if;
  if new.status = 'draft' and not (
    exists (select 1 from storage.objects
      where bucket_id = 'spontaneous-originals'
        and name = new.photographer_id::text || '/' || new.id::text)
    and exists (select 1 from storage.objects
      where bucket_id = 'spontaneous-downloads'
        and name = new.photographer_id::text || '/' || new.id::text || '.jpg')
  ) then
    raise exception 'Import incomplet';
  end if;
  return new;
end;
$$;
revoke all on function public.spontaneous_validate_transition() from public, anon, authenticated;
create trigger spontaneous_validate_transition before update on public.spontaneous_photos
  for each row execute function public.spontaneous_validate_transition();

create function public.spontaneous_available(gallery uuid, photo uuid default null)
returns table (id uuid, photographer_id uuid, expires_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.photographer_id, p.taken_at + interval '24 hours'
  from public.spontaneous_photos p
  where p.gallery_code = gallery
    and p.status = 'published'
    and p.taken_at <= statement_timestamp()
    and p.taken_at > statement_timestamp() - interval '24 hours'
    and (photo is null or p.id = photo)
  order by p.taken_at desc, p.id
  limit 100;
$$;
revoke all on function public.spontaneous_available(uuid, uuid) from public, anon, authenticated;
grant execute on function public.spontaneous_available(uuid, uuid) to service_role;
