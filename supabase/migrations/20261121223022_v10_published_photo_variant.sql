-- Existing derivatives have no reliable record of which version was chosen.
alter table public.photos add column published_version text
  check (published_version in ('original','enhanced'));
alter table public.spontaneous_photos add column published_version text
  check (published_version in ('original','enhanced'));

-- New drafts start with an unretouched JPEG derivative.
alter table public.photos alter column published_version set default 'original';
alter table public.spontaneous_photos alter column published_version set default 'original';
grant update (published_version) on public.spontaneous_photos to authenticated;
