\set ON_ERROR_STOP on
begin;
insert into spontaneous_private.photographer_sessions(id,photographer_id,expires_at)
values ('12000000-0000-4000-8000-000000000033','11000000-0000-4000-8000-000000000001',now()+interval '15 minutes');
set local role authenticated;
set local request.jwt.sub = '11000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"session_id":"12000000-0000-4000-8000-000000000033","app_metadata":{"spontaneous_photographer":true}}';

insert into public.events(id,photographer_id,city,name,event_date,event_number,publication_mode,status,started_at)
values ('21000000-0000-4000-8000-000000000033',auth.uid(),'Marseille','V11 test','2027-01-02',1,'manual','active',now());

do $$
declare
  event_key constant uuid := '21000000-0000-4000-8000-000000000033';
  contributor uuid;
begin
  assert public.v11_enable_contributions(event_key,true);
  contributor := public.v11_update_contributor(event_key,null,'Camille','Test',repeat('a',64),'review',null);
  assert (select count(*) from public.v11_list_contributors(event_key)) = 1;
  assert not has_schema_privilege('authenticated','contributor_private','USAGE');
  assert not has_function_privilege('authenticated','public.v11_contributor_login(text,text,text)','EXECUTE');
  assert not has_function_privilege('anon','public.v11_list_contributors(uuid)','EXECUTE');
  perform set_config('v11_test.contributor',contributor::text,true);
end;
$$;

reset role;
set local role service_role;
do $$
begin
  assert public.v11_contributor_login(repeat('a',64),repeat('b',64),repeat('c',64));
  assert public.v11_contributor_session(repeat('b',64))->>'permission' = 'review';
  assert public.v11_contributor_session(repeat('e',64)) is null;
  for i in 1..8 loop
    assert not public.v11_contributor_login(repeat('d',64),repeat('b',64),repeat('f',64));
  end loop;
  assert not public.v11_contributor_login(repeat('a',64),repeat('d',64),repeat('f',64));
end;
$$;

reset role;
set local role authenticated;
select public.v11_update_contributor('21000000-0000-4000-8000-000000000033',
  current_setting('v11_test.contributor')::uuid,null,null,null,'direct',null);
reset role;
set local role service_role;
do $$ begin
  assert public.v11_contributor_session(repeat('b',64))->>'permission' = 'direct';
end $$;

reset role;
set local role authenticated;
select public.v11_update_contributor('21000000-0000-4000-8000-000000000033',
  current_setting('v11_test.contributor')::uuid,null,null,null,null,'suspended');
reset role;
set local role service_role;
do $$ begin
  assert public.v11_contributor_session(repeat('b',64)) is null;
  assert not public.v11_contributor_login(repeat('a',64),repeat('d',64),repeat('c',64));
end $$;

reset role;
set local role authenticated;
select public.v11_update_contributor('21000000-0000-4000-8000-000000000033',
  current_setting('v11_test.contributor')::uuid,null,null,null,null,'active');
reset role;
set local role service_role;
do $$ begin
  assert public.v11_contributor_login(repeat('a',64),repeat('d',64),repeat('c',64));
end $$;

reset role;
set local role authenticated;
update public.events set status='finished' where id='21000000-0000-4000-8000-000000000033';
reset role;
set local role service_role;
do $$ begin
  assert public.v11_contributor_session(repeat('d',64)) is null;
  assert not public.v11_contributor_login(repeat('a',64),repeat('e',64),repeat('c',64));
end $$;
reset role;
rollback;
