-- Storage PUT is implemented as an upsert and evaluates the insert guard as well.
alter policy spontaneous_storage_insert_guard on storage.objects with check (
  bucket_id not in ('spontaneous-originals','spontaneous-downloads') or exists (
    select 1 from public.spontaneous_photos p
    where p.photographer_id=(select auth.uid())
      and storage.objects.name=p.photographer_id::text||'/'||p.id::text||
        case when bucket_id='spontaneous-downloads' then '.jpg' else '' end
      and (p.status='staging' or (
        bucket_id='spontaneous-downloads' and p.status in ('draft','withdrawn')
        and p.taken_at>statement_timestamp()-interval '24 hours'
      ))
  )
);
