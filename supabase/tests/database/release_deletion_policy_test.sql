begin;
set local search_path=public,extensions;
select plan(37);
create function pg_temp.claim(a uuid,s uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',s,'role','authenticated')::text,true);
 perform set_config('request.jwt.claim.sub',a::text,true);
end$$;
insert into auth.users(id,email,email_confirmed_at) values
 ('26120600-0000-4000-8000-000000000101','erase-a@example.test',now()),
 ('26120600-0000-4000-8000-000000000102','erase-b@example.test',now()),
 ('26120600-0000-4000-8000-000000000103','owner-a@example.test',now()),
 ('26120600-0000-4000-8000-000000000104','owner-b@example.test',now());
create temp table deletion_devices as select n,public.register_installation(repeat(n::text,64),null,repeat(n::text,64)) as id from generate_series(1,4) n;
insert into private.account_sessions(account_id,session_id,installation_id,started_at,last_active_at)
 select ('26120600-0000-4000-8000-'||lpad((100+n)::text,12,'0'))::uuid,
 ('26120600-0000-4000-8000-'||lpad((200+n)::text,12,'0'))::uuid,id,clock_timestamp(),clock_timestamp() from deletion_devices;
insert into private.account_devices(account_id,installation_id) select account_id,installation_id from private.account_sessions where account_id::text like '26120600-%';
insert into public.questions(id,question_text,asked_on,status) values('26120600-0000-4000-8000-000000000001','Should cities grow more trees?',(clock_timestamp() at time zone 'utc')::date,'live');
select is(public.get_voting_policy()->>'guest_voting_enabled','true','Guest voting enabled by default');
update private.runtime_controls set guest_voting_enabled=false where singleton;
select is(public.get_voting_policy()->>'guest_voting_enabled','false','Public policy reflects DB-only switch');
select is((select status from public.submit_vote(repeat('2',64),null,'26120600-0000-4000-8000-000000000001','YES','26120600-0000-4000-8000-000000000301',null)),'AUTH_REQUIRED','Guest is rejected authoritatively after toggle');
select throws_ok($$insert into public.votes(question_id,installation_id,choice) select '26120600-0000-4000-8000-000000000001',id,'YES' from deletion_devices where n=2$$,'42501','AUTH_REQUIRED','Direct legacy insert cannot bypass policy');
select is((select status from public.submit_vote(repeat('1',64),'26120600-0000-4000-8000-000000000101','26120600-0000-4000-8000-000000000001','YES','26120600-0000-4000-8000-000000000302','26120600-0000-4000-8000-000000000201')),'ACCEPTED','Current verified account can vote when guests disabled');
update private.runtime_controls set guest_voting_enabled=true where singleton;
select is((select status from public.submit_vote(repeat('2',64),null,'26120600-0000-4000-8000-000000000001','NO','26120600-0000-4000-8000-000000000303',null)),'ACCEPTED','Reenabling policy restores guest eligibility');
insert into private.account_vote_history(account_id,question_id,vote_id) select '26120600-0000-4000-8000-000000000102',question_id,id from public.votes where installation_id=(select id from deletion_devices where n=2);
insert into private.device_upvote_allowance(installation_id,voted_on,submission_id) select id,(clock_timestamp() at time zone 'utc')::date,gen_random_uuid() from deletion_devices where n=1;
insert into public.questions(id,question_text,asked_on,status,results_finalized_at) values('26120600-0000-4000-8000-000000000002','A historical selected question?',(clock_timestamp() at time zone 'utc')::date-10,'archived',clock_timestamp()-interval '9 days');
insert into public.question_results(question_id,yes_count,no_count,result,finalized_at) values('26120600-0000-4000-8000-000000000002',3,2,'YES',clock_timestamp()-interval '9 days');
insert into public.question_submissions(author_id,question_text,submitted_on,status,selected_question_id) values
 ('26120600-0000-4000-8000-000000000101','Pending personal question?',(clock_timestamp() at time zone 'utc')::date,'pending',null),
 ('26120600-0000-4000-8000-000000000101','Historical selected source?',(clock_timestamp() at time zone 'utc')::date-11,'selected','26120600-0000-4000-8000-000000000002');
select pg_temp.claim('26120600-0000-4000-8000-000000000101','26120600-0000-4000-8000-000000000201');
select is(public.get_account_deletion_status()->>'requires_reauthentication','false','Fresh login is eligible for deletion');
update private.account_sessions set started_at=clock_timestamp()-interval '11 minutes' where account_id='26120600-0000-4000-8000-000000000101';
select is(public.get_account_deletion_status()->>'requires_reauthentication','true','Old lease requires a new OTP login');
select throws_ok($$select public.request_account_deletion('26120600-0000-4000-8000-000000000101','26120600-0000-4000-8000-000000000201',repeat('1',64),'26120600-0000-4000-8000-000000000401')$$,'42501','Sign in again before deleting your account.','Server rejects stale reauthentication');
update private.account_sessions set started_at=clock_timestamp() where account_id='26120600-0000-4000-8000-000000000101';
select throws_ok($$select public.request_account_deletion('26120600-0000-4000-8000-000000000101','26120600-0000-4000-8000-000000000201',repeat('2',64),'26120600-0000-4000-8000-000000000401')$$,'42501','Account device mismatch.','Deletion binds origin device');
select is(public.request_account_deletion('26120600-0000-4000-8000-000000000101','26120600-0000-4000-8000-000000000201',repeat('1',64),'26120600-0000-4000-8000-000000000401'),'26120600-0000-4000-8000-000000000401'::uuid,'Accepted deletion creates durable request');
select ok(not public.session_status(),'Pending erasure cannot authorize more private activity');
select throws_ok($$update private.account_sessions set session_id=gen_random_uuid() where account_id='26120600-0000-4000-8000-000000000101'$$,'42501','Account deletion is pending.','Pending deletion cannot reactivate a lease');
insert into public.submission_votes(voter_id,submission_id) select '26120600-0000-4000-8000-000000000101',id from public.question_submissions where question_text='Pending personal question?';
select lives_ok($$delete from auth.users where id='26120600-0000-4000-8000-000000000101'$$,'Auth deletion succeeds even with accepted immutable votes');
select is((select count(*)::integer from public.votes where question_id='26120600-0000-4000-8000-000000000001'),2,'Deleting an account preserves accepted vote totals');
select is((select count(*)::integer from public.votes where question_id='26120600-0000-4000-8000-000000000001' and account_id is null and installation_id is null),1,'Deleted raw vote retains no account or device link');
select is((select count(*)::integer from private.account_vote_history where account_id='26120600-0000-4000-8000-000000000101'),0,'Personal canonical history erased');
select is((select count(*)::integer from public.question_submissions where question_text='Pending personal question?' and author_id is null),1,'Unselected community submission remains unattributed');
select is((select author_id from public.question_submissions where selected_question_id='26120600-0000-4000-8000-000000000002'),null::uuid,'Selected public source is unattributed');
select is((select total_votes from public.question_results where question_id='26120600-0000-4000-8000-000000000002'),5::bigint,'Finalized snapshot unchanged');
select is((select status from private.account_deletion_jobs where id='26120600-0000-4000-8000-000000000401'),'completed','Deletion job completed transactionally');
select is((select account_id from private.account_deletion_jobs where id='26120600-0000-4000-8000-000000000401'),null::uuid,'Completed job scrubs account UUID');
select is((select count(*)::integer from private.vote_idempotency where installation_id=(select id from deletion_devices where n=1)),0,'Old receipt ownership links erased');
select is((select count(*)::integer from private.device_upvote_allowance where installation_id=(select id from deletion_devices where n=1)),1,'Same-day device upvote allowance survives');
select is((select status from public.submit_vote(repeat('1',64),null,'26120600-0000-4000-8000-000000000001','NO','26120600-0000-4000-8000-000000000304',null)),'ALREADY_VOTED','Deleted account cannot cast a second same-day guest vote');
select is((select accepted_choice from public.get_device_vote_receipt(repeat('1',64),null,repeat('1',64),'26120600-0000-4000-8000-000000000001',null)),null::text,'Restored device receipt does not expose deleted answer');
select is((select count(*)::integer from public.get_device_vote_receipt(repeat('1',64),null,repeat('1',64),'26120600-0000-4000-8000-000000000001',null)),1,'Receipt status reconciles erased vote before resubmission');
select throws_ok($$update public.votes set choice='NO' where question_id='26120600-0000-4000-8000-000000000001' and installation_id is null$$,'23514','Accepted votes are immutable.','Erasure does not permit answer mutation');
select lives_ok($$delete from auth.users where id='26120600-0000-4000-8000-000000000102'$$,'Deletion also erases imported guest ownership safely');
select is((select count(*)::integer from public.votes where question_id='26120600-0000-4000-8000-000000000001' and installation_id is null),2,'Imported answer loses its device link too');
insert into private.community_roles(user_id,role) values('26120600-0000-4000-8000-000000000103','admin'),('26120600-0000-4000-8000-000000000104','admin');
select lives_ok($$delete from auth.users where id='26120600-0000-4000-8000-000000000104'$$,'An Admin can be deleted while another active Admin remains');
select throws_ok($$delete from auth.users where id='26120600-0000-4000-8000-000000000103'$$,'42501','Appoint another Admin before deleting your account.','Direct Auth deletion cannot remove last Admin');
select ok(not has_function_privilege('authenticated','public.request_account_deletion(uuid,uuid,text,uuid)','EXECUTE'),'Client cannot skip gateway CAPTCHA by calling deletion request RPC');
select ok(not has_function_privilege('service_role','private.submit_vote(text,uuid,uuid,text,uuid,uuid)','EXECUTE'),'Old service entrypoint cannot bypass guest-policy wrapper');
select ok(not has_table_privilege('anon','private.device_vote_blocks','SELECT'),'Guest cannot inspect retained device protection records');
select is((select count(*)::integer from public.submission_votes where voter_id is null),1,'Deleted account upvote remains in community count');
select is((select count(*)::integer from public.question_submissions where question_text='Pending personal question?' and author_id is null),1,'Deleted account question remains stored without owner');
select * from finish();
rollback;
