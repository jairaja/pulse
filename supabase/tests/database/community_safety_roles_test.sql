begin;
set local search_path=public,extensions;
select no_plan();
\ir ../helpers/session-fixtures.sql
insert into auth.users(id,email,email_confirmed_at) values
 ('26120610-0000-4000-8000-000000000001','admin@safety.test',now()),
 ('26120610-0000-4000-8000-000000000002','member@safety.test',now()),
 ('26120610-0000-4000-8000-000000000003','author@safety.test',now()),
 ('26120610-0000-4000-8000-000000000004','moderator@safety.test',now());
select pg_temp.enroll_sessions();
insert into private.community_roles(user_id,role) values
 ('26120610-0000-4000-8000-000000000001','admin'),('26120610-0000-4000-8000-000000000004','moderator');
insert into public.question_submissions(id,author_id,question_text) values
 ('26120611-0000-4000-8000-000000000001','26120610-0000-4000-8000-000000000003','Should neighbourhoods plant more trees?');
select ok(not has_function_privilege('anon','public.report_question(text,uuid,text,text,uuid,uuid)','EXECUTE'),'Guests cannot submit reports with invented identities');
select ok(not has_table_privilege('authenticated','private.community_roles','INSERT'),'Clients cannot self-promote');
select ok(not has_table_privilege('authenticated','private.question_reports','SELECT'),'Report identities remain private');
select pg_temp.test_user('26120610-0000-4000-8000-000000000002');
select throws_ok($$select public.admin_list_roles()$$,'42501','Admin access is required.','Members cannot enumerate role emails');
select throws_ok($$select public.list_question_reports()$$,'42501','Moderator access is required.','Members cannot read reports');
delete from private.community_rules_acceptances where user_id=auth.uid();
select is(public.get_community_safety_status()->>'rules_accepted','false','Rules require explicit account consent');
select throws_ok($$select public.accept_community_rules('2026-12-06',auth.uid(),false)$$,'22023','Confirm the minimum-age declaration before accepting.','Minimum age is explicitly declared');
select throws_ok($$select public.accept_community_rules('old-version',auth.uid(),true)$$,'22023','The community rules changed. Read the current version first.','Old rules cannot be accepted');
select throws_ok($$select public.accept_community_rules('2026-12-06','26120610-0000-4000-8000-000000000003',true)$$,'42501','Account changed. Refresh and try again.','Consent cannot cross accounts');
select lives_ok($$select public.accept_community_rules('2026-12-06',auth.uid(),true)$$,'Current rules acceptance succeeds');
select is(public.get_community_safety_status()->>'rules_accepted','true','Acceptance is restored from the account');
select throws_ok($$update private.community_rules_versions set minimum_age=13 where active$$,'42501','Publish a new community rules version to change content or minimum age.','Age changes require a new immutable version');
create temp table report_id as select public.report_question('submission','26120611-0000-4000-8000-000000000001','spam','Please review this question.','26120612-0000-4000-8000-000000000001',auth.uid()) as id;
select is(public.report_question('submission','26120611-0000-4000-8000-000000000001','spam','Please review this question.','26120612-0000-4000-8000-000000000001',auth.uid()),(select id from report_id),'Report retry is idempotent');
select throws_ok($$select public.report_question('submission','26120611-0000-4000-8000-000000000001','hate','Changed request','26120612-0000-4000-8000-000000000001',auth.uid())$$,'22023','This report request conflicts with an earlier request.','Report request cannot be rebound');
create temp table blocked as select public.block_question_contributor('submission','26120611-0000-4000-8000-000000000001',auth.uid()) as id;
select is(jsonb_array_length(public.list_blocked_contributors()),1,'Viewer can inspect opaque block entries');
select is(jsonb_array_length(public.browse_brewing_questions()->'items'),0,'Blocked contributor removed from viewer feed');
select lives_ok($$select public.unblock_contributor((select id from blocked),auth.uid())$$,'Viewer can unblock');
select is(jsonb_array_length(public.browse_brewing_questions()->'items'),1,'Unblock restores public feed');
select pg_temp.test_user('26120610-0000-4000-8000-000000000003');
select throws_ok($$select public.block_question_contributor('submission','26120611-0000-4000-8000-000000000001',auth.uid())$$,'22023','You cannot block your own account.','Own contributor cannot be blocked');
select pg_temp.test_user('26120610-0000-4000-8000-000000000004');
select throws_ok($$select public.admin_set_moderator('member@safety.test',true,'Testing permissions',auth.uid())$$,'42501','Admin access is required.','Moderator cannot assign roles');
select is(jsonb_array_length(public.list_question_reports()),1,'Moderator sees report queue');
select throws_ok($$select public.list_question_reports(null)$$,'22023','Invalid report page size.','Null page size cannot disable the report queue bound');
select lives_ok($$select public.review_question_report((select id from report_id),'hide','Confirmed inappropriate content',auth.uid())$$,'Moderator can hide reported question with reason');
select is((select status from public.question_submissions where id='26120611-0000-4000-8000-000000000001'),'hidden','Hidden submission no longer participates');
select is((select reason from private.moderation_action_audit limit 1),'Confirmed inappropriate content','Reason is privately audited');
select throws_ok($$select public.review_question_report((select id from report_id),'dismiss','Changed decision',auth.uid())$$,'22023','This report has already changed. Refresh the queue.','Old report revision cannot be applied twice');
select pg_temp.test_user('26120610-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_set_moderator('unknown@safety.test',true,'Testing lookup',auth.uid())$$,'22023','No verified account matches that email.','Only an exact verified account can be appointed');
select lives_ok($$select public.admin_set_moderator(' MEMBER@safety.test ',true,'Trusted community volunteer',auth.uid())$$,'Admin appoints Moderator by verified email');
select is((select role from private.community_roles where user_id='26120610-0000-4000-8000-000000000002'),'moderator','Role persisted');
select lives_ok($$select public.admin_set_moderator('member@safety.test',true,'Duplicate add retry',auth.uid())$$,'Role add retry is harmless');
select is((select count(*)::integer from private.role_assignment_audit),1,'Role retry does not multiply audit actions');
select lives_ok($$select public.admin_set_moderator('member@safety.test',false,'Volunteer stepping down',auth.uid())$$,'Admin revokes Moderator');
select throws_ok($$select public.admin_set_moderator('admin@safety.test',false,'Attempt self removal',auth.uid())$$,'42501','Admin roles cannot be changed from Moderator management.','Screen cannot remove or demote Admin');
select pg_temp.test_user('26120610-0000-4000-8000-000000000002');
select throws_ok($$select public.list_question_reports()$$,'42501','Moderator access is required.','Revoked Moderator loses privilege immediately');
insert into public.questions(id,question_text,asked_on,status,results_finalized_at)
 values('26120611-0000-4000-8000-000000000010','A selected historical community question?',current_date-20,'archived',now()-interval '19 days');
insert into public.question_submissions(id,author_id,question_text,submitted_on,status,selected_question_id)
 values('26120611-0000-4000-8000-000000000011','26120610-0000-4000-8000-000000000003','A selected source question?',current_date-21,'selected','26120611-0000-4000-8000-000000000010');
select lives_ok($$select public.block_question_contributor('question','26120611-0000-4000-8000-000000000010',auth.uid())$$,'A selected question contributor can be blocked');
select ok(not private.question_visible('26120611-0000-4000-8000-000000000010',auth.uid()),'Block applies to finalized content');
select lives_ok($$delete from auth.users where id='26120610-0000-4000-8000-000000000003'$$,'Blocked author may still delete their account');
select ok(not private.question_visible('26120611-0000-4000-8000-000000000010',auth.uid()),'Erasing the author does not make blocked historical text reappear');
select ok(not private.contributor_visible(null,auth.uid(),'26120611-0000-4000-8000-000000000001'),'Erasing attribution also preserves the viewer hide for unselected submissions');
select ok(private.question_visible('26120611-0000-4000-8000-000000000010','26120610-0000-4000-8000-000000000004'),'Personal hide does not censor other viewers');
select * from finish();
rollback;
