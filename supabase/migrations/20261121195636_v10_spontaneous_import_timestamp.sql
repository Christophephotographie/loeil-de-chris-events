-- New uploads use the same server clock as created_at. Existing rows retain their dates.
alter table public.spontaneous_photos
  alter column taken_at set default statement_timestamp();
