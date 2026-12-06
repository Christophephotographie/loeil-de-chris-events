\set ON_ERROR_STOP on
begin;
set local time zone 'Europe/Paris';
insert into spontaneous_private.photographer_sessions(id,photographer_id,expires_at)
values ('12000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000001',now()+interval '15 minutes');
set local role authenticated;
set local request.jwt.sub = '11000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"session_id":"12000000-0000-4000-8000-000000000001","app_metadata":{"spontaneous_photographer":true}}';

insert into public.events(id,photographer_id,city,name,event_date,event_number,publication_mode,status,started_at)
values ('21000000-0000-4000-8000-000000000001',auth.uid(),'Marseille','Recette V10','2026-01-01',1,'manual','active',now());
insert into storage.objects(bucket_id,name) values
 ('event-photos','uploads/11000000-0000-4000-8000-000000000001/events/21000000-0000-4000-8000-000000000001/photo.jpg'),
 ('event-photos-optimized','11000000-0000-4000-8000-000000000001/21000000-0000-4000-8000-000000000001/31000000-0000-4000-8000-000000000001.jpg');
insert into public.photos(id,event_id,storage_path,optimized_path,status)
values ('31000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','fixture.jpg',
 '11000000-0000-4000-8000-000000000001/21000000-0000-4000-8000-000000000001/31000000-0000-4000-8000-000000000001.jpg','published');
do $$ begin
 assert public.v10_event_code('21000000-0000-4000-8000-000000000001') ~ '^[A-HJ-NP-Z2-9]{6}$';
 assert (select status from public.events where name='Recette V10')='active';
end $$;

reset role;
set local role supabase_storage_admin;
do $$ begin
 assert not has_table_privilege(current_user,'public.events','SELECT');
 assert not has_table_privilege(current_user,'public.events','UPDATE');
 assert not has_function_privilege('authenticated','public.v10_guard_event_upload()','EXECUTE');
 assert not (select prosecdef from pg_proc where oid='public.v10_assert_event_active(uuid)'::regprocedure);
end $$;
insert into storage.objects(bucket_id,name) values
 ('event-photos','uploads/11000000-0000-4000-8000-000000000001/events/21000000-0000-4000-8000-000000000001/storage-service.jpg');
do $$ begin
 begin
  insert into storage.objects(bucket_id,name) values
  ('event-photos','uploads/11000000-0000-4000-8000-000000000002/events/21000000-0000-4000-8000-000000000001/wrong-owner.jpg');
  raise assert_failure using message='wrong owner accepted';
 exception when raise_exception then assert sqlerrm like 'Ajout impossible%'; end;
end $$;
reset role;
set local role authenticated;

update public.events set status='finished',finished_at='2020-01-01',access_expires_at='2099-01-01' where name='Recette V10';
do $$ begin
 assert (select access_expires_at-finished_at=interval '720 hours' and finished_at>now()-interval '2 seconds'
   from public.events where name='Recette V10');
 begin
  update public.events set status='active' where name='Recette V10';
  raise assert_failure using message='event reopened';
 exception when raise_exception then assert sqlerrm='Clôture définitive'; end;
 begin
  insert into public.photos(id,event_id,storage_path,status)
  values(gen_random_uuid(),'21000000-0000-4000-8000-000000000001','late.jpg','pending');
  raise assert_failure using message='late row accepted';
 exception when raise_exception then assert sqlerrm like 'Ajout impossible%'; end;
 begin
  insert into storage.objects(bucket_id,name) values
  ('event-photos','uploads/11000000-0000-4000-8000-000000000001/events/21000000-0000-4000-8000-000000000001/late.jpg');
  raise assert_failure using message='late storage accepted';
 exception when raise_exception then assert sqlerrm like 'Ajout impossible%'; end;
 assert (select count(*) from public.photos)=1;
end $$;

reset role;
set local role service_role;
do $$
declare code text; credential uuid; ticket uuid; result jsonb;
begin
 select e.code into code from spontaneous_private.event_codes e where event_id='21000000-0000-4000-8000-000000000001';
 result:=public.v10_event_guest_access(code);
 assert (result->>'valid')::boolean;
 credential:=(result->>'guest_token')::uuid;
 assert jsonb_array_length(public.v10_event_guest_gallery(credential,null,0)->'photos')=1;
 assert (select expires_at>now()+interval '29 days' from spontaneous_private.event_guest_sessions where token=credential);
 ticket:=(public.v10_event_guest_transfer(credential,null)->>'ticket')::uuid;
 result:=public.v10_event_guest_transfer(null,ticket);
 assert (result->>'valid')::boolean;
 assert (result->>'guest_token')::uuid<>credential;
 assert not (public.v10_event_guest_transfer(null,ticket)->>'valid')::boolean;
 assert jsonb_array_length(public.v10_event_guest_gallery(credential,'31000000-0000-4000-8000-000000000002',0)->'photos')=0;
end $$;
reset role;
-- Keep a legacy numeric code valid alongside the new alphanumeric generator.
update spontaneous_private.event_codes set code='001234'
 where event_id='21000000-0000-4000-8000-000000000001';
set local role service_role;
do $$ begin
 assert (public.v10_event_guest_access('001234')->>'valid')::boolean;
end $$;
reset role;
-- Age the fixture without invoking the irreversible closure transition.
alter table public.events disable trigger v10_event_closure;
update public.events set finished_at=clock_timestamp()-interval '719 hours 59 minutes',
 access_expires_at=clock_timestamp()+interval '1 minute' where name='Recette V10';
do $$
declare credential uuid;
begin
 select token into credential from spontaneous_private.event_guest_sessions;
 assert (public.v10_event_guest_gallery(credential,null,0)->>'valid')::boolean;
 assert extract(epoch from ((timestamptz '2026-03-28 18:00+01'+interval '720 hours')-
                             timestamptz '2026-03-28 18:00+01'))=2592000;
end $$;
update public.events set finished_at=clock_timestamp()-interval '720 hours',
 access_expires_at=clock_timestamp() where name='Recette V10';
alter table public.events enable trigger v10_event_closure;
set local role service_role;
do $$
declare code text; credential uuid;
begin
 select e.code into code from spontaneous_private.event_codes e where event_id='21000000-0000-4000-8000-000000000001';
 select s.token into credential from spontaneous_private.event_guest_sessions s where event_id='21000000-0000-4000-8000-000000000001';
 assert (public.v10_event_guest_access(code)->>'expired')::boolean;
 assert (public.v10_event_guest_gallery(credential,null,0)->>'expired')::boolean;
 assert (public.v10_event_guest_gallery(credential,'31000000-0000-4000-8000-000000000001',0)->>'expired')::boolean;
 assert (select count(*) from public.photos)=1;
end $$;
reset role;
reset request.jwt.sub;
reset request.jwt.claims;
set local role anon;
do $$ begin
 assert not has_function_privilege('anon','public.v10_event_guest_access(text)','EXECUTE');
 assert not has_function_privilege('authenticated','public.v10_event_guest_gallery(uuid,uuid,integer)','EXECUTE');
 assert not exists(select 1 from storage.objects where bucket_id in ('event-photos','event-photos-optimized'));
end $$;
rollback;
