begin;
set local search_path=public,extensions;
select no_plan();
\ir ../helpers/session-fixtures.sql
insert into auth.users(id,email,email_confirmed_at) values
 ('26120620-0000-4000-8000-000000000001','admin@ann.test',now()),
 ('26120620-0000-4000-8000-000000000002','member@ann.test',now()),
 ('26120620-0000-4000-8000-000000000003','mod@ann.test',now());
select pg_temp.enroll_sessions();
insert into private.community_roles(user_id,role) values
 ('26120620-0000-4000-8000-000000000001','admin'),('26120620-0000-4000-8000-000000000003','moderator');
create temp table languages as select jsonb_object_agg(code,jsonb_build_object('title','Pulse update','body','A test announcement.')) as translations from unnest(array['en','zh-Hans','hi','es','ar','fr','pt','ru']) code;
select ok(not has_function_privilege('anon','public.admin_list_announcements()','EXECUTE'),'Guests cannot read draft administration');
select ok(not has_function_privilege('anon','public.set_announcement_read(uuid,integer,boolean,uuid)','EXECUTE'),'Guest read states are never persisted as accounts');
select ok(not has_table_privilege('authenticated','private.announcement_reads','SELECT'),'Read state table remains private');
select pg_temp.test_user('26120620-0000-4000-8000-000000000003');
select throws_ok($$select public.admin_list_announcements()$$,'42501','Admin access is required.','Moderator cannot publish Announcements');
select pg_temp.test_user('26120620-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_save_announcement(null,0,'{"en":{"title":"Test","body":"English only."}}',now(),null,true,'Testing translations',auth.uid())$$,'22023','Review all eight visible language translations before publishing.','All supported translations required before publication');
select throws_ok($$select public.admin_save_announcement(null,0,(select translations from languages),now(),now()-interval '1 day',true,'Invalid test dates',auth.uid())$$,'22023','Enter valid announcement text, dates and an audit reason.','Invalid schedule rejected');
select throws_ok($$select public.admin_save_announcement(null,0,(select translations from languages),now(),null,true,'Wrong account owner','26120620-0000-4000-8000-000000000002')$$,'42501','Account changed. Refresh and try again.','In-flight editor cannot write as replacement account');
create temp table ann as select (public.admin_save_announcement(null,0,(select translations from languages),now()-interval '1 minute',null,true,'Initial publication',auth.uid())->>'id')::uuid as id;
select is((select count(*)::integer from private.announcement_audit),1,'Publication records private audit');
select is(jsonb_array_length(public.sync_announcements('fr')->'items'),1,'Published announcement visible in French');
select is(public.sync_announcements('fr')->'items'->0->>'fallback','false','Requested language delivered');
select is(public.sync_announcements('ur')->'items'->0->>'fallback','true','Older hidden-locale clients receive English fallback without requiring new Urdu content');
create temp table watermark as select (public.sync_announcements()->>'cursor')::bigint as seq;
select is(jsonb_array_length(public.sync_announcements('en',(select seq from watermark))->'items'),0,'Unchanged incremental sync is empty');
select pg_temp.test_user('26120620-0000-4000-8000-000000000002');
select lives_ok($$select public.set_announcement_read((select id from ann),1,true,auth.uid())$$,'Member can mark current revision read');
select is(public.announcement_read_states(array[(select id from ann)])->0->>'read_revision','1','Read revision stored on account');
select throws_ok($$select public.set_announcement_read((select id from ann),1,true,'26120620-0000-4000-8000-000000000001')$$,'42501','Account changed. Refresh and try again.','Read writes bind expected account');
select lives_ok($$select public.set_announcement_read((select id from ann),1,false,auth.uid())$$,'Member can mark unread');
select is(public.announcement_read_states(array[(select id from ann)])->0->>'read_revision','0','Unread state persists');
select pg_temp.test_user('26120620-0000-4000-8000-000000000001');
select is(public.announcement_read_states(array[(select id from ann)])->0->>'read_revision','0','One account cannot inherit another read state');
select lives_ok($$select public.admin_save_announcement((select id from ann),1,(select translations from languages),now()-interval '1 minute',null,true,'Reviewed updated copy',auth.uid())$$,'Admin can publish a new revision');
select throws_ok($$select public.admin_save_announcement((select id from ann),1,(select translations from languages),now(),null,true,'Stale editor retry',auth.uid())$$,'40001','This announcement changed. Refresh before saving.','Optimistic revision prevents stale overwrite');
select is(public.sync_announcements('en',(select seq from watermark))->'items'->0->>'revision','2','Incremental cursor returns updated revision');
select throws_ok($$select public.set_announcement_read((select id from ann),1,true,auth.uid())$$,'22023','This announcement changed. Refresh before marking it.','Cannot mark an old revision current');
select lives_ok($$select public.admin_save_announcement((select id from ann),2,(select translations from languages),now()-interval '1 minute',null,false,'Withdraw outdated copy',auth.uid())$$,'Admin can withdraw published copy');
select is(public.sync_announcements('en',(select seq from watermark))->'items'->0->>'action','remove','Incremental tombstone removes withdrawn announcement');
select is(jsonb_array_length(public.sync_announcements()->'items'),0,'New device never downloads withdrawn text');
create temp table future_ann as select (public.admin_save_announcement(null,0,(select translations from languages),now()+interval '1 day',now()+interval '2 days',true,'Scheduled future publication',auth.uid())->>'id')::uuid as id;
select is(jsonb_array_length(public.sync_announcements()->'items'),0,'Future publication stays hidden');
update private.announcements set starts_at=now()-interval '1 second' where id=(select id from future_ann);
select is(jsonb_array_length(public.sync_announcements()->'items'),1,'Due publication activates without waiting for a separate worker');
create temp table before_expiry as select (public.sync_announcements()->>'cursor')::bigint as seq;
update private.announcements set starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' where id=(select id from future_ann);
select is(public.sync_announcements('en',(select seq from before_expiry))->'items'->0->>'action','remove','Expiry generates tombstone');
select throws_ok($$select public.sync_announcements('en',-1)$$,'22023','Invalid announcement cursor or language.','Negative cursor rejected');
select throws_ok($$select public.sync_announcements('en',0,null,101)$$,'22023','Invalid announcement cursor or language.','Page size bounded');
select throws_ok($$select public.sync_announcements('en',0,9223372036854775807)$$,'22023','Refresh Announcements to continue.','Forged future watermark rejected');
delete from private.community_roles where user_id='26120620-0000-4000-8000-000000000001';
select throws_ok($$select public.admin_list_announcements()$$,'42501','Admin access is required.','Revoked Admin cannot use stale editor');
select * from finish();
rollback;
