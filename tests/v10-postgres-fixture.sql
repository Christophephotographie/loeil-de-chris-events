create role anon;
create role authenticated;
create role service_role bypassrls;
create role supabase_storage_admin bypassrls;
create schema auth;
create schema storage;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  'select nullif(current_setting(''request.jwt.sub'', true), '''')::uuid';
create function auth.jwt() returns jsonb language sql stable as
  'select nullif(current_setting(''request.jwt.claims'', true), '''')::jsonb';
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid() primary key, bucket_id text references storage.buckets, name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema auth,storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated;
-- Make sure even a broad pre-existing policy cannot grant access to the V10 objects.
create policy legacy_broad on storage.objects for all to public using (true) with check (true);
insert into storage.buckets values ('event-photos','event-photos',false,null,null);
insert into storage.objects (bucket_id,name) values ('event-photos','legacy.jpg');
insert into auth.users values ('11000000-0000-4000-8000-000000000001'), ('11000000-0000-4000-8000-000000000002');

-- Model the Storage service that can write objects without privileges on public.events.
grant usage on schema storage to supabase_storage_admin;
grant insert on storage.objects to supabase_storage_admin;
