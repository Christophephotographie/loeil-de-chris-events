\set ON_ERROR_STOP on
\set event '21000000-0000-4000-8000-000000000010'
\set manual_photo '31000000-0000-4000-8000-000000000010'
\set auto_photo '31000000-0000-4000-8000-000000000011'
begin;

insert into spontaneous_private.photographer_sessions(id,photographer_id,expires_at)
values ('12000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000001',now()+interval '15 minutes');
set local role authenticated;
set local request.jwt.sub = '11000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"session_id":"12000000-0000-4000-8000-000000000001","app_metadata":{"spontaneous_photographer":true}}';

select 'uploads/' || auth.uid() || '/events/' || :'event' || '/manual.jpg' as manual_original,
       auth.uid() || '/' || :'event' || '/' || :'manual_photo' || '.jpg' as manual_derivative,
       'uploads/' || auth.uid() || '/events/' || :'event' || '/auto.jpg' as auto_original,
       auth.uid() || '/' || :'event' || '/' || :'auto_photo' || '.jpg' as auto_derivative
\gset

insert into public.events(id,photographer_id,city,name,event_date,event_number,publication_mode,status,started_at)
values (:'event',auth.uid(),'Marseille','Recette publication V10',current_date,1,'manual','active',now());
select public.v10_event_code(:'event') as event_code \gset

insert into storage.objects(bucket_id,name) values ('event-photos',:'manual_original');
insert into public.photos(id,event_id,storage_path,status) values (:'manual_photo',:'event',:'manual_original','pending');
insert into storage.objects(bucket_id,name) values ('event-photos-optimized',:'manual_derivative');
update public.photos set optimized_path=:'manual_derivative' where id=:'manual_photo' returning id \gset
reset role;

-- Assert against the same guest RPC used for both listing and downloads.
create function pg_temp.check_gallery(credential uuid, photo_id uuid, expected integer)
returns void language plpgsql as $$
declare listing jsonb; download jsonb;
begin
 listing := public.v10_event_guest_gallery(credential,null,0);
 download := public.v10_event_guest_gallery(credential,photo_id,0);
 assert (listing->>'valid')::boolean and (download->>'valid')::boolean;
 assert jsonb_array_length(listing->'photos')=expected;
 assert jsonb_array_length(download->'photos')=expected;
 if expected=1 then
   assert listing->'photos'->0->>'id'=photo_id::text;
   assert download->'photos'->0->>'id'=photo_id::text;
 end if;
end $$;

set local role service_role;
select public.v10_event_guest_access(:'event_code')->>'guest_token' as ticket \gset
select pg_temp.check_gallery(:'ticket',:'manual_photo',0);
\echo 'PostgreSQL : import manuel enregistré, exclu de la liste et du téléchargement invité.'

set local role authenticated;
update public.photos set status='published',published_at=now()
 where id=:'manual_photo' and event_id=:'event' and status='pending' returning id \gset
set local role service_role;
select pg_temp.check_gallery(:'ticket',:'manual_photo',1);
\echo 'PostgreSQL : publication visible et téléchargeable avec le même ticket.'

set local role authenticated;
update public.photos set status='withdrawn'
 where id=:'manual_photo' and event_id=:'event' and status='published' returning id \gset
select id from storage.objects where bucket_id='event-photos' and name=:'manual_original' \gset
select id from storage.objects where bucket_id='event-photos-optimized' and name=:'manual_derivative' \gset
set local role service_role;
select pg_temp.check_gallery(:'ticket',:'manual_photo',0);
\echo 'PostgreSQL : retrait appliqué à la liste et au téléchargement invité, objets conservés.'

set local role authenticated;
update public.events set publication_mode='automatic' where id=:'event' and photographer_id=auth.uid() returning id \gset
insert into storage.objects(bucket_id,name) values ('event-photos',:'auto_original');
insert into public.photos(id,event_id,storage_path,status) values (:'auto_photo',:'event',:'auto_original','pending');
insert into storage.objects(bucket_id,name) values ('event-photos-optimized',:'auto_derivative');
update public.photos set optimized_path=:'auto_derivative',status='published',published_at=now()
 where id=:'auto_photo' returning id \gset
set local role service_role;
select pg_temp.check_gallery(:'ticket',:'auto_photo',1);
\echo 'PostgreSQL : seul le nouvel import automatique est visible.'

set local role authenticated;
select public.v10_set_diffusion(true);
update public.events set status='finished' where id=:'event';
with removed as (
 delete from storage.objects where bucket_id='event-photos-optimized' and name=:'auto_derivative' returning id
)
select 1 / case when count(*)=0 then 1 else 0 end as published_file_retained from removed;
with removed as (
 delete from public.photos where id=:'manual_photo' returning id
)
select 1 / case when count(*)=0 then 1 else 0 end as row_retained_until_files_deleted from removed;
delete from storage.objects where bucket_id='event-photos-optimized' and name=:'manual_derivative' returning id \gset
delete from storage.objects where bucket_id='event-photos' and name=:'manual_original' returning id \gset
delete from public.photos where id=:'manual_photo' returning id \gset
set local role service_role;
select (public.v10_event_guest_gallery(:'ticket',:'auto_photo',0)->>'suspended')::boolean as stopped \gset
\if :stopped
\else
\quit 2
\endif
set local role authenticated;
select public.v10_set_diffusion(false);
set local role service_role;
select pg_temp.check_gallery(:'ticket',:'auto_photo',1);
set local role authenticated;
do $$ begin assert (select count(*) from public.photos)=1; end $$;
\echo 'STOP : fermeture de l’événement, suppression explicite d’une photo retirée, conservation de la photo publiée et reprise.'

reset role;
reset request.jwt.sub;
reset request.jwt.claims;
set local role anon;
do $$ begin
 assert not has_function_privilege('anon','public.v10_event_guest_gallery(uuid,uuid,integer)','EXECUTE');
 assert not exists(select from storage.objects where bucket_id in ('event-photos','event-photos-optimized'));
end $$;
rollback;
\echo 'PostgreSQL : accès direct anonyme interdit, transaction de test annulée.'
