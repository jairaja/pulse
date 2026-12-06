begin;
select no_plan();
\ir ../helpers/session-fixtures.sql
select ok(not has_function_privilege('anon','public.begin_engagement_session(text)','execute'),'browser cannot directly mint analytics sessions');
select ok(not has_function_privilege('authenticated','public.record_engagement_batch(text,uuid,jsonb)','execute'),'account clients cannot bypass the collection gateway');
select ok(not has_table_privilege('anon','private.engagement_events','select'),'raw metrics stay private');
select ok(not has_table_privilege('authenticated','private.engagement_sessions','select'),'members cannot enumerate random analytics capabilities');
select throws_ok($$select public.begin_engagement_session('old-consent')$$,'22023','Current analytics consent is required.','consent version is explicit');
create temporary table metric_fixture as select public.begin_engagement_session('2026-12-06')->>'token' as token;
select is(length((select token from metric_fixture)),64,'server issues random 256-bit capability');
select is(public.record_engagement_batch((select token from metric_fixture),'45000000-0000-4000-8000-000000000001',
  '[{"event":"active_time","screen":"brewing","duration_ms":15000,"channel":"none"}]')->>'accepted','1','bounded active foreground interval accepted');
select is(public.record_engagement_batch((select token from metric_fixture),'45000000-0000-4000-8000-000000000001',
  '[{"event":"active_time","screen":"brewing","duration_ms":15000,"channel":"none"}]')->>'replayed','true','same batch idempotent after lost response');
select is((select count(*)::integer from private.engagement_events),1,'replay never duplicates metrics');
select throws_ok($$select public.record_engagement_batch((select token from metric_fixture),'45000000-0000-4000-8000-000000000001',
  '[{"event":"active_time","screen":"today","duration_ms":15000,"channel":"none"}]')$$,'22023','Engagement batch conflict.','request id cannot change payload');
select throws_ok($$select public.record_engagement_batch((select token from metric_fixture),'45000000-0000-4000-8000-000000000002',
  '[{"event":"screen_view","screen":"account","duration_ms":0,"email":"private@example.test"}]')$$,'22023','Invalid engagement batch.','arbitrary properties including email are rejected');
select throws_ok($$select public.record_engagement_batch((select token from metric_fixture),'45000000-0000-4000-8000-000000000002',
  '[{"event":"vote_accepted","screen":"today","duration_ms":0,"answer":"YES"}]')$$,'22023','Invalid engagement batch.','raw answer cannot be sent');
select throws_ok($$select public.record_engagement_batch((select token from metric_fixture),'45000000-0000-4000-8000-000000000002',
  '[{"event":"active_time","screen":"today","duration_ms":60001}]')$$,'22023','Invalid engagement batch.','unbounded active interval rejected');
update private.engagement_sessions set event_count=500;
select throws_ok($$select public.record_engagement_batch((select token from metric_fixture),'45000000-0000-4000-8000-000000000003',
  '[{"event":"screen_view","screen":"today","duration_ms":0}]')$$,'P0001','Engagement session limit reached.','global session event bound enforced');
select lives_ok($$select public.erase_engagement_session((select token from metric_fixture))$$,'possession of capability permits erasure');
select is((select count(*)::integer from private.engagement_events),0,'erasure deletes that capability event rows');
select is((select count(*)::integer from private.engagement_batches),0,'erasure also removes deduplication history');
update private.engagement_controls set max_sessions_per_minute=1,issued=1,window_started=clock_timestamp();
select throws_ok($$select public.begin_engagement_session('2026-12-06')$$,'P0001','Engagement collection is busy.','new sessions have a global per-minute budget');
update private.engagement_controls set issued=0;

insert into auth.users(id,email_confirmed_at) values ('45000000-0000-4000-8000-000000000101',now()),('45000000-0000-4000-8000-000000000102',now());
select pg_temp.enroll_sessions();
select pg_temp.test_user('45000000-0000-4000-8000-000000000101');
set local role authenticated;
select throws_ok($$select public.engagement_summary(7)$$,'42501','Admin access is required.','member cannot inspect engagement reports');
select is(public.my_pulse_insights(7)->'answers'->>'answered','0','empty history has honest zero totals');
select is(jsonb_array_length(public.my_pulse_insights(7)->'timeline'),7,'timeline fills exactly seven UTC dates');
select throws_ok($$select public.my_pulse_insights(100000)$$,'22023','Choose a 7, 30 or 90 day range.','no unbounded history generation');
reset role;
insert into private.community_roles(user_id,role) values('45000000-0000-4000-8000-000000000101','admin');
set local role authenticated;
select is(public.engagement_summary(7),'[]'::jsonb,'Admin sees aggregate report only');
reset role;
select pg_temp.test_user('45000000-0000-4000-8000-000000000102');
set local role authenticated;
select is(public.my_pulse_insights(30)->'answers'->>'answered','0','different account never sees another history');
reset role;
select * from finish();
rollback;
