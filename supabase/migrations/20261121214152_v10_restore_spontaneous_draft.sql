create or replace function public.spontaneous_validate_transition() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not (
    (old.status in ('staging', 'withdrawn') and new.status = 'draft')
    or (old.status = 'draft' and new.status = 'published')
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
