-- The V10 visitor path streams through the Edge function so it can recheck
-- publication and suspension on every read. Prevent direct signed read links.
create policy v10_no_signed_photo_links on storage.objects as restrictive for select to authenticated
  using (
    bucket_id not in ('event-photos','event-photos-optimized','spontaneous-originals','spontaneous-downloads')
    or coalesce(current_setting('storage.operation',true),'') not in ('storage.object.sign','storage.object.sign_many')
  );
