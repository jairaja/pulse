-- Public reporting, personal contributor blocks, auditable moderation and Admin-managed Moderators.
create table private.community_rules_versions (
  version text primary key, rules jsonb not null check(jsonb_typeof(rules)='array'),
  minimum_age integer not null default 16 check(minimum_age between 13 and 21),
  active boolean not null default false, published_at timestamptz not null default clock_timestamp()
);
create unique index one_active_community_rules on private.community_rules_versions((true)) where active;
insert into private.community_rules_versions(version,rules,active,published_at) values('2026-12-06',
  '["Ask a clear yes-or-no question without targeting a private person.","No threats, hate, harassment, sexual exploitation, personal information or illegal content.","No spam, impersonation, deceptive links or attempts to manipulate voting.","Report harmful content and respect moderation decisions. Publication can be withdrawn after review."]',true,clock_timestamp());
create table private.community_rules_acceptances (
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null references private.community_rules_versions(version),
  accepted_at timestamptz not null default clock_timestamp(), primary key(user_id,version)
);
create function private.immutable_community_rules() returns trigger language plpgsql set search_path='' as $$
begin
  raise exception using errcode='42501',message='Publish a new community rules version to change content or minimum age.';
end $$;
create trigger community_rules_immutable before update of version,rules,minimum_age,published_at on private.community_rules_versions
  for each row execute function private.immutable_community_rules();
revoke all on function private.immutable_community_rules() from public,anon,authenticated,service_role;
create table private.contributor_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  check(blocker_id<>blocked_user_id), unique(blocker_id,blocked_user_id)
);
create table private.question_reports (
  id uuid primary key default gen_random_uuid(), reporter_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null, kind text not null check(kind in ('submission','question')), target_id uuid not null,
  author_id uuid references auth.users(id) on delete set null,
  category text not null check(category in ('harassment','hate','sexual','violence','personal_information','spam','other')),
  details text not null default '' check(length(details)<=1000),
  status text not null default 'open' check(status in ('open','dismissed','hidden')),
  created_at timestamptz not null default clock_timestamp(), reviewed_at timestamptz,
  unique(reporter_id,kind,target_id), unique(reporter_id,request_id)
);
create index question_reports_queue on private.question_reports(created_at,id) where status='open';
create table private.moderation_action_audit (
  id bigint generated always as identity primary key, report_id uuid references private.question_reports(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null, action text not null check(action in ('dismiss','hide')),
  kind text not null, target_id uuid not null, reason text not null check(length(btrim(reason)) between 5 and 1000),
  created_at timestamptz not null default clock_timestamp()
);
create table private.suppressed_questions (
  question_id uuid primary key references public.questions(id) on delete cascade,
  hidden_at timestamptz not null default clock_timestamp()
);
create table private.role_assignment_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  target_id uuid references auth.users(id) on delete set null,
  action text not null check(action in ('add_moderator','remove_moderator')),
  reason text not null check(length(btrim(reason)) between 5 and 1000),
  created_at timestamptz not null default clock_timestamp()
);
revoke all on private.community_rules_versions,private.community_rules_acceptances,private.contributor_blocks,
 private.question_reports,private.moderation_action_audit,private.suppressed_questions,private.role_assignment_audit from public,anon,authenticated;

create function private.assert_staff(p_admin_only boolean default false) returns text
language plpgsql security definer set search_path='' as $$
declare v_role text;
begin
  perform private.assert_current_session();
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('community-role-admin',0));
  select role into v_role from private.community_roles where user_id=auth.uid();
  if v_role is null or (p_admin_only and v_role<>'admin') then
    raise exception using errcode='42501',message=case when p_admin_only then 'Admin access is required.' else 'Moderator access is required.' end;
  end if;
  return v_role;
end $$;
create function private.assert_community_rules(p_account uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from private.community_rules_versions v join private.community_rules_acceptances a
    on a.version=v.version and a.user_id=p_account where v.active) then
    raise exception using errcode='42501',message='Accept the current community rules before submitting.';
  end if;
end $$;
create function public.get_community_rules() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('version',version,'rules',rules,'minimum_age',minimum_age) from private.community_rules_versions where active;
$$;
create function public.accept_community_rules(p_version text,p_expected_user uuid,p_age_confirmed boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_current_session();
  if p_age_confirmed is distinct from true then raise exception using errcode='22023',message='Confirm the minimum-age declaration before accepting.'; end if;
  if not exists(select 1 from private.community_rules_versions where active and version=p_version) then
    raise exception using errcode='22023',message='The community rules changed. Read the current version first.';
  end if;
  insert into private.community_rules_acceptances(user_id,version) values(auth.uid(),p_version) on conflict do nothing;
end $$;
create function public.get_community_safety_status() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_current_session();
  return (select jsonb_build_object('version',v.version,'minimum_age',v.minimum_age,'rules_accepted',exists(select 1 from private.community_rules_acceptances a where a.user_id=auth.uid() and a.version=v.version)) from private.community_rules_versions v where active);
end $$;

create function private.contributor_visible(p_author uuid,p_viewer uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from private.contributor_blocks b where b.blocker_id=p_viewer and b.blocked_user_id=p_author);
$$;
create function private.question_visible(p_question uuid,p_viewer uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from private.suppressed_questions where question_id=p_question)
    and not exists(select 1 from public.question_submissions s where s.selected_question_id=p_question
      and not private.contributor_visible(s.author_id,p_viewer));
$$;
create function private.report_target(p_kind text,p_id uuid) returns uuid
language plpgsql stable security definer set search_path='' as $$
declare v_author uuid;
begin
  if p_kind='submission' then
    select author_id into v_author from public.question_submissions where id=p_id and status in ('open','selected');
  elsif p_kind='question' then
    if not exists(select 1 from public.questions where id=p_id and status in ('live','archived')) then
      raise exception using errcode='22023',message='This question is not publicly available.';
    end if;
    select author_id into v_author from public.question_submissions where selected_question_id=p_id;
    return v_author;
  else raise exception using errcode='22023',message='Invalid question type.';
  end if;
  if not found then raise exception using errcode='22023',message='This question is not publicly available.'; end if;
  return v_author;
end $$;

create function public.report_question(p_kind text,p_id uuid,p_category text,p_details text,p_request uuid,p_expected_user uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_author uuid; v_id uuid;
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_current_session();
  if p_id is null or p_request is null or p_category is null or p_category not in ('harassment','hate','sexual','violence','personal_information','spam','other')
    or p_details is null or length(p_details)>1000 then raise exception using errcode='22023',message='Choose a report category and use at most 1000 characters.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('question-report:'||auth.uid()::text,0));
  select id into v_id from private.question_reports where reporter_id=auth.uid() and request_id=p_request;
  if found then
    if not exists(select 1 from private.question_reports where id=v_id and kind=p_kind and target_id=p_id and category=p_category and details=btrim(p_details)) then
      raise exception using errcode='22023',message='This report request conflicts with an earlier request.';
    end if;
    return v_id;
  end if;
  select id into v_id from private.question_reports where reporter_id=auth.uid() and kind=p_kind and target_id=p_id;
  if found then return v_id; end if;
  if (select count(*) from private.question_reports where reporter_id=auth.uid() and created_at>clock_timestamp()-interval '24 hours')>=10 then
    raise exception using errcode='P0001',message='Your reports are being reviewed. Please try again later.';
  end if;
  v_author:=private.report_target(p_kind,p_id);
  insert into private.question_reports(reporter_id,request_id,kind,target_id,author_id,category,details)
    values(auth.uid(),p_request,p_kind,p_id,v_author,p_category,btrim(p_details)) returning id into v_id;
  return v_id;
end $$;
create function public.block_question_contributor(p_kind text,p_id uuid,p_expected_user uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_author uuid;v_id uuid;
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_current_session(); v_author:=private.report_target(p_kind,p_id);
  if v_author is null then raise exception using errcode='22023',message='There is no contributor account to block for this question.'; end if;
  if v_author=auth.uid() then raise exception using errcode='22023',message='You cannot block your own account.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('contributor-block:'||auth.uid()::text,0));
  if (select count(*) from private.contributor_blocks where blocker_id=auth.uid())>=500 and not exists(select 1 from private.contributor_blocks where blocker_id=auth.uid() and blocked_user_id=v_author) then
    raise exception using errcode='P0001',message='Your blocked-contributor list is full.';
  end if;
  insert into private.contributor_blocks(blocker_id,blocked_user_id) values(auth.uid(),v_author)
    on conflict(blocker_id,blocked_user_id) do update set blocker_id=excluded.blocker_id returning id into v_id;
  return v_id;
end $$;
create function public.list_blocked_contributors() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_current_session();
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'created_at',created_at) order by created_at desc),'[]'::jsonb)
    from private.contributor_blocks where blocker_id=auth.uid());
end $$;
create function public.unblock_contributor(p_block_id uuid,p_expected_user uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_current_session(); delete from private.contributor_blocks where id=p_block_id and blocker_id=auth.uid();
end $$;

create function public.admin_list_roles() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_staff(true);
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id',r.user_id,'email',u.email,'role',r.role,'assigned_at',r.assigned_at) order by r.assigned_at),'[]'::jsonb)
    from private.community_roles r join auth.users u on u.id=r.user_id);
end $$;
create function public.admin_set_moderator(p_email text,p_enabled boolean,p_reason text,p_expected_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_role text;
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_current_session();
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('community-role-admin',0));
  if not exists(select 1 from private.community_roles where user_id=auth.uid() and role='admin') then
    raise exception using errcode='42501',message='Admin access is required.';
  end if;
  if p_enabled is null or p_email is null or length(p_email)>254 or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then
    raise exception using errcode='22023',message='Enter an exact verified-account email and a reason of 5 to 1000 characters.';
  end if;
  if (select count(*) from private.role_assignment_audit where actor_id=auth.uid() and created_at>clock_timestamp()-interval '1 hour')>=20 then
    raise exception using errcode='P0001',message='Too many role changes. Please try again later.';
  end if;
  select id into v_user from auth.users where lower(email)=lower(btrim(p_email)) and email_confirmed_at is not null;
  if v_user is null then raise exception using errcode='22023',message='No verified account matches that email.'; end if;
  select role into v_role from private.community_roles where user_id=v_user;
  if v_user=auth.uid() or v_role='admin' then raise exception using errcode='42501',message='Admin roles cannot be changed from Moderator management.'; end if;
  if p_enabled and v_role='moderator' or not p_enabled and v_role is null then return; end if;
  if p_enabled then insert into private.community_roles(user_id,role) values(v_user,'moderator');
  else delete from private.community_roles where user_id=v_user and role='moderator'; end if;
  insert into private.role_assignment_audit(actor_id,target_id,action,reason)
    values(auth.uid(),v_user,case when p_enabled then 'add_moderator' else 'remove_moderator' end,btrim(p_reason));
end $$;

create function public.list_question_reports(p_limit integer default 30,p_before timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_staff();
  if p_limit is null or p_limit not between 1 and 50 then raise exception using errcode='22023',message='Invalid report page size.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
    select r.id,r.kind,r.target_id,r.category,r.details,r.created_at,
      case when r.kind='submission' then (select question_text from public.question_submissions where id=r.target_id)
        else (select question_text from public.questions where id=r.target_id) end as question_text
    from private.question_reports r where r.status='open' and (p_before is null or r.created_at<p_before)
    order by r.created_at desc,r.id desc limit p_limit) r);
end $$;
create function public.review_question_report(p_report uuid,p_action text,p_reason text,p_expected_user uuid) returns void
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
      update public.question_submissions set status='hidden' where id=v_r.target_id and status in ('open','pending');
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

-- The original application validators execute first, then this shared lock serializes safety hiding.
create function private.reject_suppressed_vote() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('question-safety:'||new.question_id::text,0));
  if exists(select 1 from private.suppressed_questions where question_id=new.question_id) then
    raise exception using errcode='23514',message='This question is unavailable for safety review.';
  end if;
  return new;
end $$;
create trigger z_reject_suppressed_votes before insert on public.votes for each row execute function private.reject_suppressed_vote();

-- Preserve the tested write primitives; old service entrypoints cannot bypass the new checks.
alter function public.accept_brewing_submission(uuid,uuid,text,text,text,uuid,uuid) set schema private;
alter function private.accept_brewing_submission(uuid,uuid,text,text,text,uuid,uuid) rename to accept_submission_before_rules;
revoke all on function private.accept_submission_before_rules(uuid,uuid,text,text,text,uuid,uuid) from public,anon,authenticated,service_role;
create function public.accept_brewing_submission(p_account uuid,p_session uuid,p_credential text,p_device_hash text,p_text text,p_request uuid,p_edit uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_account_session(p_account,p_session);
  perform private.assert_community_rules(p_account);
  return private.accept_submission_before_rules(p_account,p_session,p_credential,p_device_hash,p_text,p_request,p_edit);
end $$;
alter function public.accept_brewing_upvote(uuid,uuid,text,text,uuid) set schema private;
alter function private.accept_brewing_upvote(uuid,uuid,text,text,uuid) rename to accept_upvote_before_blocks;
revoke all on function private.accept_upvote_before_blocks(uuid,uuid,text,text,uuid) from public,anon,authenticated,service_role;
create function public.accept_brewing_upvote(p_account uuid,p_session uuid,p_credential text,p_device_hash text,p_submission uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_account_session(p_account,p_session);
  if exists(select 1 from public.question_submissions s where id=p_submission and not private.contributor_visible(s.author_id,p_account)) then
    raise exception using errcode='42501',message='This contributor is blocked. Unblock them before upvoting.';
  end if;
  return private.accept_upvote_before_blocks(p_account,p_session,p_credential,p_device_hash,p_submission);
end $$;

-- Retain immutable aggregate rows; hide restricted text in public discovery/read paths.
create or replace function public.get_today_question(p_language_code text default 'en')
returns table(id uuid,question_text text,source_language text,asked_on date,sponsored boolean,server_time timestamptz,voting_closes_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  perform private.ensure_daily_rollover(clock_timestamp());
  return query select q.id,coalesce(t.translated_text,q.question_text),q.source_language,q.asked_on,q.sponsored,clock_timestamp(),((q.asked_on+1)::timestamp at time zone 'utc')
    from public.questions q left join public.question_translations t on t.question_id=q.id and t.language_code=nullif(btrim(p_language_code),'') and t.is_selected
    where q.status='live' and q.asked_on=(clock_timestamp() at time zone 'utc')::date and private.question_visible(q.id,auth.uid()) limit 1;
end $$;
create or replace function public.list_finalized_results(p_language_code text default 'en',p_limit integer default 20,p_before date default null)
returns table(question_id uuid,question_text text,source_language text,asked_on date,sponsored boolean,yes_count bigint,no_count bigint,total_votes bigint,result text,finalized_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  perform private.ensure_daily_rollover(clock_timestamp());
  return query select q.id,coalesce(t.translated_text,q.question_text),q.source_language,q.asked_on,q.sponsored,r.yes_count,r.no_count,r.total_votes,r.result,r.finalized_at
    from public.question_results r join public.questions q on q.id=r.question_id left join public.question_translations t on t.question_id=q.id and t.language_code=nullif(btrim(p_language_code),'') and t.is_selected
    where q.status='archived' and q.results_finalized_at=r.finalized_at and r.finalized_at<=clock_timestamp() and (p_before is null or q.asked_on<p_before)
    and p_limit between 1 and 100 and private.question_visible(q.id,auth.uid()) order by q.asked_on desc limit greatest(0,least(p_limit,100));
end $$;

revoke all on function private.assert_staff(boolean),private.assert_community_rules(uuid),private.contributor_visible(uuid,uuid),private.question_visible(uuid,uuid),private.report_target(text,uuid),private.reject_suppressed_vote() from public,anon,authenticated,service_role;
revoke all on function public.get_community_rules(),public.accept_community_rules(text,uuid,boolean),public.get_community_safety_status(),public.report_question(text,uuid,text,text,uuid,uuid),public.block_question_contributor(text,uuid,uuid),public.list_blocked_contributors(),public.unblock_contributor(uuid,uuid),public.admin_list_roles(),public.admin_set_moderator(text,boolean,text,uuid),public.list_question_reports(integer,timestamptz),public.review_question_report(uuid,text,text,uuid),public.accept_brewing_submission(uuid,uuid,text,text,text,uuid,uuid),public.accept_brewing_upvote(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.get_community_rules() to anon,authenticated;
grant execute on function public.accept_community_rules(text,uuid,boolean),public.get_community_safety_status(),public.report_question(text,uuid,text,text,uuid,uuid),public.block_question_contributor(text,uuid,uuid),public.list_blocked_contributors(),public.unblock_contributor(uuid,uuid),public.admin_list_roles(),public.admin_set_moderator(text,boolean,text,uuid),public.list_question_reports(integer,timestamptz),public.review_question_report(uuid,text,text,uuid) to authenticated;
grant execute on function public.accept_brewing_submission(uuid,uuid,text,text,text,uuid,uuid),public.accept_brewing_upvote(uuid,uuid,text,text,uuid) to service_role;



create or replace function public.browse_brewing_questions(p_sort text default 'most_upvoted',p_filter text default 'all',
  p_limit integer default 20,p_cursor jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz; v_as_of timestamptz; v_day date; v_user uuid := auth.uid();
  v_id uuid; v_time timestamptz; v_count bigint; v_rows jsonb; v_items jsonb; v_last jsonb; v_next jsonb;
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  if p_sort is null or p_sort not in ('most_upvoted','newest','oldest') or p_filter is null
    or p_filter not in ('all','mine','others','today') or p_limit is null or p_limit not between 1 and 100 then
    raise exception using errcode='22023',message='Invalid question filters.';
  end if;
  if p_filter in ('mine','others') and v_user is null then
    raise exception using errcode='42501',message='Sign in to use this filter.';
  end if;
  if p_cursor is null then
    -- Commit fence: all earlier shared-lock writes finish before we pin the snapshot time.
    -- Later writes capture created_at only AFTER their shared lock, so pages have stable ranks.
    perform pg_catalog.pg_advisory_xact_lock(70757365);
    v_now := clock_timestamp(); v_as_of := v_now;
    perform private.ensure_daily_rollover(v_now);
  else
    v_now := clock_timestamp();
    begin
      if jsonb_typeof(p_cursor)<>'object' or p_cursor->>'sort' is distinct from p_sort
        or p_cursor->>'filter' is distinct from p_filter
        or p_cursor->>'scope' is distinct from coalesce(v_user::text,'guest') then
        raise exception 'invalid cursor';
      end if;
      v_as_of := (p_cursor->>'as_of')::timestamptz;
      v_id := (p_cursor->>'id')::uuid; v_time := (p_cursor->>'created_at')::timestamptz;
      v_count := (p_cursor->>'upvotes')::bigint;
      if v_as_of is null or v_id is null or v_time is null or v_count is null or v_count<0
        or v_time>v_as_of or v_as_of>v_now or v_as_of<v_now-interval '10 minutes'
        or (v_as_of at time zone 'utc')::date<>(v_now at time zone 'utc')::date then
        raise exception 'expired cursor';
      end if;
    exception when others then
      raise exception using errcode='22023',message='Refresh the question list to continue.';
    end;
  end if;
  v_day := (v_as_of at time zone 'utc')::date;
  with ranked as (
    select s.id,s.question_text,s.created_at,
      (select count(*) from public.submission_votes v where v.submission_id=s.id and v.created_at<=v_as_of) as upvote_count,
      coalesce(s.author_id=v_user,false) as is_own,
      exists(select 1 from public.submission_votes v where v.submission_id=s.id and v.voter_id=v_user and v.voted_on=v_day) as upvoted_today
    from public.question_submissions s where s.status='open' and s.created_at<=v_as_of
      and private.contributor_visible(s.author_id,v_user)
      and (p_filter='all' or (p_filter='mine' and s.author_id=v_user)
        or (p_filter='others' and s.author_id<>v_user) or (p_filter='today' and s.submitted_on=v_day))
  ), paged as (
    select * from ranked r where p_cursor is null
      or (p_sort='most_upvoted' and (r.upvote_count,r.created_at,r.id)<(v_count,v_time,v_id))
      or (p_sort='newest' and (r.created_at,r.id)<(v_time,v_id))
      or (p_sort='oldest' and (r.created_at,r.id)>(v_time,v_id))
    order by case when p_sort='most_upvoted' then r.upvote_count end desc,
      case when p_sort in ('most_upvoted','newest') then r.created_at end desc,
      case when p_sort='oldest' then r.created_at end asc,
      case when p_sort='oldest' then r.id end asc, r.id desc limit p_limit+1
  ) select coalesce(jsonb_agg(to_jsonb(paged)),'[]'::jsonb) into v_rows from paged;
  select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into v_items
    from jsonb_array_elements(v_rows) with ordinality as a(value,ord) where ord<=p_limit;
  if jsonb_array_length(v_rows)>p_limit then
    v_last := v_items->(p_limit-1);
    v_next := jsonb_build_object('sort',p_sort,'filter',p_filter,'scope',coalesce(v_user::text,'guest'),
      'as_of',v_as_of,'id',v_last->>'id','created_at',v_last->>'created_at','upvotes',v_last->>'upvote_count');
  end if;
  return jsonb_build_object('items',v_items,'next_cursor',v_next,'server_time',clock_timestamp());
end;
$$;

create or replace function public.search_public_questions(p_query text,p_limit integer default 6)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  if p_query is null or length(btrim(p_query))<2 or octet_length(p_query)>4096 or p_limit not between 1 and 10 then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
    select * from (
      select s.id,s.question_text,'brewing'::text as destination,s.created_at,
        extensions.similarity(s.question_text,p_query) as score from public.question_submissions s
        where status='open' and private.contributor_visible(s.author_id,auth.uid()) and (s.question_text operator(extensions.%) p_query or s.question_text ilike '%'||replace(replace(replace(btrim(p_query),'\','\\'),'%','\%'),'_','\_')||'%')
      union all
      select q.id,q.question_text,case when q.status='live' then 'today' else 'past-results' end,q.created_at,
        extensions.similarity(q.question_text,p_query) from public.questions q
        where q.status in ('live','archived') and private.question_visible(q.id,auth.uid()) and (q.question_text operator(extensions.%) p_query or q.question_text ilike '%'||replace(replace(replace(btrim(p_query),'\','\\'),'%','\%'),'_','\_')||'%')
    ) hits order by score desc,created_at desc,id limit p_limit) r);
end $$;

alter function public.resolve_public_question(uuid,text) set schema private;
alter function private.resolve_public_question(uuid,text) rename to resolve_before_safety;
revoke all on function private.resolve_before_safety(uuid,text) from public,anon,authenticated,service_role;
create function public.resolve_public_question(p_id uuid,p_kind text default 'question') returns jsonb
language plpgsql security definer set search_path='' as $$
declare v jsonb;
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  v:=private.resolve_before_safety(p_id,p_kind);
  if v is null then return null; end if;
  if v->>'destination'='brewing' then
    if exists(select 1 from public.question_submissions s where s.id=p_id and not private.contributor_visible(s.author_id,auth.uid())) then return null; end if;
  elsif not private.question_visible((v->>'id')::uuid,auth.uid()) then return null;
  end if;
  return v;
end $$;
revoke all on function public.resolve_public_question(uuid,text) from public,anon,authenticated;
grant execute on function public.resolve_public_question(uuid,text) to anon,authenticated;
create or replace function public.public_question_summaries(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  if p_ids is null or cardinality(p_ids) not between 1 and 20 then return '[]'::jsonb; end if;
  perform private.ensure_daily_rollover(clock_timestamp());
  return (select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'text',q.question_text,'asked_on',q.asked_on,
    'destination',case when q.status='live' then 'today' else 'past-results' end)),'[]'::jsonb)
    from public.questions q where q.id=any(p_ids) and q.status in ('live','archived') and private.question_visible(q.id,auth.uid()));
end $$;
create or replace function public.list_brewing_submissions(p_limit integer default 20,p_before uuid default null)
returns table(id uuid,question_text text,created_at timestamptz,upvote_count bigint,is_own boolean,upvoted_today boolean)
language sql stable security definer set search_path='' as $$
  select s.id,s.question_text,s.created_at,(select count(*) from public.submission_votes v where v.submission_id=s.id),
    coalesce(s.author_id=auth.uid(),false),exists(select 1 from public.submission_votes v where v.submission_id=s.id and v.voter_id=auth.uid() and v.voted_on=(now() at time zone 'utc')::date)
  from public.question_submissions s where s.status='open' and p_limit between 1 and 100 and private.contributor_visible(s.author_id,auth.uid())
    and (p_before is null or (s.created_at,s.id)<(select c.created_at,c.id from public.question_submissions c where c.id=p_before))
  order by s.created_at desc,s.id desc limit greatest(0,least(p_limit,100));
$$;

-- Sensitive details expire; aggregate results and active safety suppression remain independent.
create function private.purge_community_safety_records() returns void
language sql security definer set search_path='' as $$
  delete from private.question_reports where status<>'open' and reviewed_at<clock_timestamp()-interval '90 days';
  delete from private.moderation_action_audit where created_at<clock_timestamp()-interval '365 days';
  delete from private.role_assignment_audit where created_at<clock_timestamp()-interval '365 days';
$$;
revoke all on function private.purge_community_safety_records() from public,anon,authenticated;
grant execute on function private.purge_community_safety_records() to service_role;
select cron.schedule('pulse-safety-retention','25 3 * * *',$$select private.purge_community_safety_records();$$);
notify pgrst,'reload schema';
