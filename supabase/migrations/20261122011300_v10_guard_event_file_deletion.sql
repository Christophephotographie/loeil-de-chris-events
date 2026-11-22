-- Existing permissive Storage policies must not bypass withdrawal.
create policy v10_guard_event_object_deletion on storage.objects as restrictive for delete to authenticated
  using (bucket_id not in ('event-photos','event-photos-optimized') or exists (
    select 1 from public.photos p where p.status='withdrawn' and case bucket_id
      when 'event-photos' then p.storage_path=storage.objects.name
      else p.optimized_path=storage.objects.name end
  ));

-- Keep the row available for a retry until both Storage deletions succeed.
alter policy v10_delete_withdrawn_event_photo on public.photos
  using (status='withdrawn' and not exists (
    select 1 from storage.objects o
    where (o.bucket_id='event-photos' and o.name=photos.storage_path)
       or (o.bucket_id='event-photos-optimized' and o.name=photos.optimized_path)
  ));
