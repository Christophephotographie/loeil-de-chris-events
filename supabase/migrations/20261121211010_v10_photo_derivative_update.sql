update storage.buckets
set allowed_mime_types=array['image/jpeg','image/png','image/webp','image/heic','image/heif']
where id='spontaneous-originals';

-- Originals are immutable. Only unpublished derivatives may be replaced.
alter policy spontaneous_storage_immutable on storage.objects
  using (bucket_id <> 'spontaneous-originals' and (
    bucket_id <> 'spontaneous-downloads' or exists (
      select 1 from public.spontaneous_photos p
      where p.photographer_id=(select auth.uid()) and p.status in ('draft','withdrawn')
        and p.taken_at > statement_timestamp()-interval '24 hours'
        and storage.objects.name=p.photographer_id::text||'/'||p.id::text||'.jpg'
    )
  ))
  with check (bucket_id <> 'spontaneous-originals' and (
    bucket_id <> 'spontaneous-downloads' or exists (
      select 1 from public.spontaneous_photos p
      where p.photographer_id=(select auth.uid()) and p.status in ('draft','withdrawn')
        and p.taken_at > statement_timestamp()-interval '24 hours'
        and storage.objects.name=p.photographer_id::text||'/'||p.id::text||'.jpg'
    )
  ));

create policy v10_update_spontaneous_derivative on storage.objects
  for update to authenticated using (bucket_id='spontaneous-downloads')
  with check (bucket_id='spontaneous-downloads');

create policy v10_update_event_derivative_guard on storage.objects
  as restrictive for update to authenticated
  using (bucket_id not in ('event-photos','event-photos-optimized') or (
    bucket_id='event-photos-optimized' and exists (
      select 1 from public.photos p
      where p.optimized_path=storage.objects.name and p.status in ('pending','withdrawn')
    )
  ))
  with check (bucket_id not in ('event-photos','event-photos-optimized') or (
    bucket_id='event-photos-optimized' and exists (
      select 1 from public.photos p
      where p.optimized_path=storage.objects.name and p.status in ('pending','withdrawn')
    )
  ));

create policy v10_update_event_derivative on storage.objects
  for update to authenticated using (bucket_id='event-photos-optimized')
  with check (bucket_id='event-photos-optimized');
