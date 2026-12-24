begin;
set local search_path=public,extensions;
select no_plan();
\ir ../helpers/session-fixtures.sql
insert into auth.users(id,email,email_confirmed_at) values
 ('26120690-0000-4000-8000-000000000001','reactivate@test.invalid',now()),
 ('26120690-0000-4000-8000-000000000002','other@test.invalid',now());
select pg_temp.enroll_sessions();
insert into public.question_submissions(id,author_id,question_text,submitted_on,status,published_at) values
 ('26120691-0000-4000-8000-000000000001','26120690-0000-4000-8000-000000000001','Should libraries open later?',current_date-20,'archived',now()-interval '20 days'),
 ('26120691-0000-4000-8000-000000000002','26120690-0000-4000-8000-000000000001','Should parks have more trees?',current_date-19,'archived',now()-interval '19 days');
insert into public.submission_votes(voter_id,submission_id,voted_on) values('26120690-0000-4000-8000-000000000002','26120691-0000-4000-8000-000000000001',current_date-10);
select ok(not has_function_privilege('authenticated','public.reactivate_brewing_question(uuid,uuid,text,text,uuid,uuid)','EXECUTE'),'Cannot bypass the CAPTCHA/attestation gateway');
select pg_temp.test_user('26120690-0000-4000-8000-000000000001');
create function pg_temp.reactivate(q uuid,r uuid) returns uuid language sql as $$
 select public.reactivate_brewing_question(auth.uid(),auth.uid(),auth.uid()::text,encode(extensions.digest(convert_to(auth.uid()::text,'utf8'),'sha256'),'hex'),q,r);
$$;
select lives_ok($$select pg_temp.reactivate('26120691-0000-4000-8000-000000000001','26120692-0000-4000-8000-000000000001')$$,'Owner can reactivate an ordinary archived candidate');
select is((select status from public.question_submissions where id='26120691-0000-4000-8000-000000000001'),'open','Reactivated question is in Brewing');
select is((select count(*)::integer from public.submission_votes where submission_id='26120691-0000-4000-8000-000000000001'),1,'Existing support remains');
select is((select submitted_on from public.question_submissions where id='26120691-0000-4000-8000-000000000001'),current_date-20,'Original submission date is preserved');
select lives_ok($$select pg_temp.reactivate('26120691-0000-4000-8000-000000000001','26120692-0000-4000-8000-000000000001')$$,'Response-loss retry uses no additional quota');
select throws_ok($$select pg_temp.reactivate('26120691-0000-4000-8000-000000000002','26120692-0000-4000-8000-000000000002')$$,'P0001','You already submitted a question today. Try again at 00:00 UTC.','Cannot reactivate another candidate today');
select throws_ok($$select pg_temp.gateway_submit_published_fixture('A new question after reactivation?')$$,'P0001','You already submitted a question today. Try again at 00:00 UTC.','New submission cannot bypass used reactivation allowance');
select is(public.get_brewing_device_allowance(auth.uid(),auth.uid(),auth.uid()::text,encode(extensions.digest(convert_to(auth.uid()::text,'utf8'),'sha256'),'hex'))->>'submitted_question_id','26120691-0000-4000-8000-000000000001','Client allowance reflects reactivation');
select pg_temp.test_user('26120690-0000-4000-8000-000000000002');
select throws_ok($$select pg_temp.reactivate('26120691-0000-4000-8000-000000000002','26120692-0000-4000-8000-000000000003')$$,'P0001','Only your archived, previously published question can be reactivated. Removed questions cannot be reactivated.','Cannot reactivate another author question');
update public.question_submissions set author_id=auth.uid(),status='hidden' where id='26120691-0000-4000-8000-000000000002';
select throws_ok($$select pg_temp.reactivate('26120691-0000-4000-8000-000000000002','26120692-0000-4000-8000-000000000003')$$,'P0001','Only your archived, previously published question can be reactivated. Removed questions cannot be reactivated.','Cannot reactivate policy-hidden content');
insert into private.moderation_action_audit(actor_id,action,kind,target_id,reason) values(auth.uid(),'hide','submission','26120691-0000-4000-8000-000000000002','Removed for policy');
update public.question_submissions set status='archived' where id='26120691-0000-4000-8000-000000000002';
select throws_ok($$select pg_temp.reactivate('26120691-0000-4000-8000-000000000002','26120692-0000-4000-8000-000000000003')$$,'P0001','Only your archived, previously published question can be reactivated. Removed questions cannot be reactivated.','Changing status does not bypass a removal audit');
delete from private.moderation_action_audit where target_id='26120691-0000-4000-8000-000000000002';
select throws_ok($$select pg_temp.reactivate('26120691-0000-4000-8000-000000000002','26120692-0000-4000-8000-000000000003')$$,'P0001','Only your archived, previously published question can be reactivated. Removed questions cannot be reactivated.','Audit retention expiry never makes a removed question eligible');
delete from public.question_submissions where id='26120691-0000-4000-8000-000000000001';
select is((select count(*)::integer from private.question_ask_days where account_id='26120690-0000-4000-8000-000000000001' and asked_on=current_date),1,'Hard cleanup cannot refund a used daily allowance');
select * from finish();
rollback;
