-- Reactivation is a daily ask, never a new question or a reset of community support.
alter table public.question_submissions drop constraint submission_status;
alter table public.question_submissions add constraint submission_status check(status in ('pending','open','selected','hidden','archived'));
-- Minimal content-safety state outlives detailed audit retention.
alter table public.question_submissions add column moderation_removed boolean not null default false;
update public.question_submissions s set moderation_removed=true where status='hidden'
 or exists(select 1 from private.community_removals where submission_id=s.id)
 or exists(select 1 from private.moderation_action_audit where kind='submission' and target_id=s.id and action='hide');
create function private.keep_submission_removal() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and old.moderation_removed then new.moderation_removed:=true; end if;
 if new.status='hidden' then new.moderation_removed:=true; end if;
 return new;
end $$;
create trigger keep_submission_removal before insert or update on public.question_submissions for each row execute function private.keep_submission_removal();
revoke all on function private.keep_submission_removal() from public,anon,authenticated,service_role;
create table private.question_ask_days (
 account_id uuid not null references auth.users(id) on delete cascade,
 -- Retain the used slot even if trusted legal/moderation cleanup hard-deletes content.
 asked_on date not null, submission_id uuid not null,
 request_id uuid, kind text not null check(kind in ('submit','reactivate')),
 primary key(account_id,asked_on), unique(account_id,request_id)
);
revoke all on private.question_ask_days from public,anon,authenticated;
insert into private.question_ask_days(account_id,asked_on,submission_id,kind)
 select author_id,submitted_on,id,'submit' from public.question_submissions where author_id is not null;
create function private.reserve_question_ask_day() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.author_id is null then return new; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('brewing-submit:'||new.author_id::text||new.submitted_on::text,0));
 if exists(select 1 from private.question_ask_days where account_id=new.author_id and asked_on=new.submitted_on) then
  raise exception 'You already submitted a question today. Try again at 00:00 UTC.';
 end if;
 insert into private.question_ask_days(account_id,asked_on,submission_id,kind) values(new.author_id,new.submitted_on,new.id,'submit');
 return new;
end $$;
create trigger reserve_question_ask_day after insert on public.question_submissions for each row execute function private.reserve_question_ask_day();
create function public.reactivate_brewing_question(p_account uuid,p_session uuid,p_credential text,p_device_hash text,p_id uuid,p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare d uuid; day date:=(clock_timestamp() at time zone 'utc')::date; s public.question_submissions%rowtype; previous private.question_ask_days%rowtype;
begin
 perform private.assert_account_session(p_account,p_session);
 perform private.assert_community_rules(p_account);
 d:=public.register_installation(p_credential,null,p_device_hash);
 perform private.assert_account_session(p_account,p_session,d);
 if p_id is null or p_request is null then raise exception 'Invalid reactivation request.'; end if;
 perform pg_catalog.pg_advisory_xact_lock_shared(70757365);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('brewing-submit:'||p_account::text||day::text,0));
 select * into previous from private.question_ask_days where account_id=p_account and request_id=p_request;
 if found then
  if previous.submission_id=p_id and previous.kind='reactivate' then return p_id; end if;
  raise exception 'This reactivation request conflicts with an earlier request.';
 end if;
 if exists(select 1 from private.question_ask_days where account_id=p_account and asked_on=day) then
  raise exception 'You already submitted a question today. Try again at 00:00 UTC.';
 end if;
 select * into s from public.question_submissions where id=p_id for update;
 if not found or s.author_id is distinct from p_account or s.status<>'archived' or s.moderation_removed or s.selected_question_id is not null or s.published_at is null
  or exists(select 1 from private.community_removals where submission_id=p_id)
  or exists(select 1 from private.moderation_action_audit where kind='submission' and target_id=p_id and action='hide') then
  raise exception 'Only your archived, previously published question can be reactivated. Removed questions cannot be reactivated.';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('question-text:'||lower(s.question_text),0));
 if exists(select 1 from public.question_submissions where status in ('open','pending') and lower(question_text)=lower(s.question_text) and id<>p_id) then
  raise exception 'This question is already in Brewing.';
 end if;
 if (clock_timestamp() at time zone 'utc')::date<>day then raise exception 'Refresh the question list to continue.'; end if;
 insert into private.question_ask_days values(p_account,day,p_id,p_request,'reactivate');
 update public.question_submissions set status='open',published_at=clock_timestamp() where id=p_id;
 return p_id;
end $$;
revoke all on function private.reserve_question_ask_day() from public,anon,authenticated,service_role;
revoke all on function public.reactivate_brewing_question(uuid,uuid,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.reactivate_brewing_question(uuid,uuid,text,text,uuid,uuid) to service_role;
notify pgrst,'reload schema';

create or replace function public.get_brewing_device_allowance(p_account uuid,p_session uuid,p_credential text,p_device_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_device uuid; v_day date:=(clock_timestamp() at time zone 'utc')::date;
begin
  perform private.assert_account_session(p_account,p_session);
  v_device:=public.register_installation(p_credential,null,p_device_hash);
  perform private.assert_account_session(p_account,p_session,v_device);
  return jsonb_build_object('server_time',clock_timestamp(),'resets_at',((v_day+1)::timestamp at time zone 'utc'),
    'submitted_question_id',(select submission_id from private.question_ask_days where account_id=p_account and asked_on=v_day),
    'upvoted_question_id',(select submission_id from private.account_upvote_allowance where account_id=p_account and voted_on>=v_day),
    'device_used',exists(select 1 from private.device_upvote_allowance where installation_id=v_device and voted_on>=v_day));
end $$;

create or replace function public.get_brewing_allowance() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_day date:=(clock_timestamp() at time zone 'utc')::date;
begin
  perform private.assert_current_session();
  return jsonb_build_object('server_time',clock_timestamp(),'resets_at',((v_day+1)::timestamp at time zone 'utc'),
    'submitted_question_id',(select submission_id from private.question_ask_days where account_id=auth.uid() and asked_on=v_day),
    'upvoted_question_id',(select submission_id from private.account_upvote_allowance where account_id=auth.uid() and voted_on>=v_day));
end $$;

create or replace function public.my_pulse_activity(p_kind text default 'answers',p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_rows jsonb; v_items jsonb; v_last jsonb; v_stats jsonb;
begin
  perform private.assert_current_session();
  if p_kind not in ('answers','upvotes','questions') or p_limit not between 1 and 50 then raise exception 'Invalid history request.'; end if;
  with activity as (
    select v.id,q.id as question_id,q.question_text,v.accepted_at as happened_at,v.choice,
      'question'::text as link_kind,case when q.status='live' then 'today' else 'past-results' end as destination,
      r.result as final_result,r.total_votes,r.yes_count,r.no_count,null::text as status
    from private.account_vote_history h join public.votes v on v.id=h.vote_id
    join public.questions q on q.id=v.question_id left join public.question_results r on r.question_id=q.id
    where p_kind='answers' and h.account_id=v_user
    union all
    select v.id,s.id,s.question_text,v.created_at,null,'submission','brewing',null,null,null,null,case when s.status='selected' and exists(select 1 from public.questions q join public.question_results r on r.question_id=q.id and r.finalized_at=q.results_finalized_at where q.id=s.selected_question_id and q.status='archived') then 'answered' when s.status='archived' and s.moderation_removed then 'hidden' else s.status end
    from public.submission_votes v join public.question_submissions s on s.id=v.submission_id
    where p_kind='upvotes' and v.voter_id=v_user
    union all
    select s.id,s.id,s.question_text,s.created_at,null,'submission','brewing',null,null,null,null,case when s.status='selected' and exists(select 1 from public.questions q join public.question_results r on r.question_id=q.id and r.finalized_at=q.results_finalized_at where q.id=s.selected_question_id and q.status='archived') then 'answered' when s.status='archived' and s.moderation_removed then 'hidden' else s.status end
    from public.question_submissions s where p_kind='questions' and s.author_id=v_user
  ), page as (
    select * from activity where p_before is null or (happened_at,id)<(p_before,coalesce(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
    order by happened_at desc,id desc limit p_limit+1
  ) select coalesce(jsonb_agg(to_jsonb(page)),'[]') into v_rows from page;
  select coalesce(jsonb_agg(value order by ord),'[]') into v_items from jsonb_array_elements(v_rows) with ordinality a(value,ord) where ord<=p_limit;
  if jsonb_array_length(v_rows)>p_limit then v_last:=v_items->(p_limit-1); end if;
  select jsonb_build_object('answers',count(*),'eligible',count(*) filter(where r.result in ('YES','NO')),
    'aligned',count(*) filter(where r.result=v.choice)) into v_stats
    from private.account_vote_history h join public.votes v on v.id=h.vote_id
    left join public.question_results r on r.question_id=v.question_id where h.account_id=v_user;
  v_stats:=v_stats||jsonb_build_object('upvotes',(select count(*) from public.submission_votes where voter_id=v_user),
    'questions',(select count(*) from public.question_submissions where author_id=v_user),
    'selected',(select count(*) from public.question_submissions where author_id=v_user and status='selected'));
  return jsonb_build_object('items',v_items,'next',case when v_last is null then null else jsonb_build_object('time',v_last->>'happened_at','id',v_last->>'id') end,'stats',v_stats);
end $$;

create or replace function public.review_question_report(p_report uuid,p_action text,p_reason text,p_expected_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_r private.question_reports%rowtype;v_question uuid;
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_staff();
  if p_action is null or p_action not in ('dismiss','hide') or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then
    raise exception using errcode='22023',message='Choose an action and enter a reason of 5 to 1000 characters.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock_shared(70757365);
  select * into v_r from private.question_reports where id=p_report for update;
  if not found or v_r.status<>'open' then raise exception using errcode='22023',message='This report has already changed. Refresh the queue.'; end if;
  if p_action='hide' then
    if v_r.kind='submission' then
      select selected_question_id into v_question from public.question_submissions where id=v_r.target_id for update;
      update public.question_submissions set status='hidden' where id=v_r.target_id and status in ('open','pending','archived');
    else v_question:=v_r.target_id; end if;
    if v_question is not null then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('question-safety:'||v_question::text,0));
      insert into private.suppressed_questions(question_id) values(v_question) on conflict do nothing;
    end if;
  end if;
  update private.question_reports set status=case when p_action='hide' then 'hidden' else 'dismissed' end,reviewed_at=clock_timestamp() where id=p_report;
  insert into private.moderation_action_audit(report_id,actor_id,action,kind,target_id,reason)
    values(p_report,auth.uid(),p_action,v_r.kind,v_r.target_id,btrim(p_reason));
end $$;
