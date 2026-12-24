-- Preserve accepted community support on account erasure without retaining account ownership.
alter table public.submission_votes alter column voter_id drop not null;
alter table public.submission_votes drop constraint submission_votes_voter_id_fkey;
alter table public.submission_votes add constraint submission_votes_voter_id_fkey foreign key(voter_id) references auth.users(id) on delete set null;
create or replace function private.erase_account_before_auth_delete() returns trigger language plpgsql security definer set search_path='' as $$
declare erased_vote record;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('account-session:'||old.id::text,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('community-role-admin',0));
 if exists(select 1 from private.community_roles where user_id=old.id and role='admin') and not exists(
  select 1 from private.community_roles r join auth.users u on u.id=r.user_id where r.role='admin' and r.user_id<>old.id
   and not exists(select 1 from private.account_deletion_jobs j where j.account_id=r.user_id and j.status in ('pending','processing'))) then
  raise exception using errcode='42501',message='Appoint another Admin before deleting your account.';
 end if;
 perform set_config('pulse.erasing_account',old.id::text,true);
 -- Device/day protection survives erasure, without retaining a historical choice-to-device relation.
 for erased_vote in select ballot.* from public.votes ballot where ballot.account_id=old.id or exists(select 1 from private.account_vote_history h where h.account_id=old.id and h.vote_id=ballot.id) for update loop
  if erased_vote.installation_id is not null then
   insert into private.device_vote_blocks(installation_id,question_id,receipt_id,accepted_at,expires_at)
   select erased_vote.installation_id,erased_vote.question_id,erased_vote.id,erased_vote.accepted_at,((q.asked_on+1)::timestamp at time zone 'utc') from public.questions q
   where q.id=erased_vote.question_id and q.asked_on=(clock_timestamp() at time zone 'utc')::date and q.status='live'
   on conflict(installation_id,question_id) do nothing;
   update public.installations set history_epoch=clock_timestamp() where id=erased_vote.installation_id;
  end if;
  delete from private.vote_idempotency where vote_id=erased_vote.id;
  update public.votes set account_id=null,installation_id=null where id=erased_vote.id;
 end loop;
 update public.installations set account_id=null,history_epoch=clock_timestamp() where account_id=old.id or id in(select installation_id from private.account_devices where account_id=old.id);
 -- Community contributions survive; only personal attribution is erased.
 update public.submission_votes set voter_id=null,installation_id=null where voter_id=old.id;
 update public.question_submissions set author_id=null where author_id=old.id;
 update private.community_removals set moderator_id=case when moderator_id=old.id then null else moderator_id end,
  submitter_id=case when submitter_id=old.id then null else submitter_id end,
  question_text=case when submitter_id=old.id then '[Deleted account content]' else question_text end
  where moderator_id=old.id or submitter_id=old.id;
 update private.submission_reviews set reviewer_id=null where reviewer_id=old.id;
 delete from private.auth_ceremonies where account_id=old.id or email_hash=encode(extensions.digest(convert_to(lower(btrim(old.email)),'utf8'),'sha256'),'hex');
 update private.account_deletion_jobs set account_id=null,status='completed',completed_at=clock_timestamp(),lease_until=null,last_error_code=null where account_id=old.id;
 perform set_config('pulse.erasing_account','',true);
 return old;
end $$;

notify pgrst,'reload schema';

-- Preserve the viewer's hide preference when an unselected contributor erases attribution.
create table private.personal_submission_hides (
 user_id uuid not null references auth.users(id) on delete cascade,
 submission_id uuid not null references public.question_submissions(id) on delete cascade,
 primary key(user_id,submission_id)
);
revoke all on private.personal_submission_hides from public,anon,authenticated;
create or replace function private.preserve_blocked_question_preferences() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into private.personal_question_hides(user_id,question_id)
 select b.blocker_id,s.selected_question_id from private.contributor_blocks b join public.question_submissions s on s.author_id=old.id
 where b.blocked_user_id=old.id and b.blocker_id<>old.id and s.selected_question_id is not null on conflict do nothing;
 insert into private.personal_submission_hides(user_id,submission_id)
 select b.blocker_id,s.id from private.contributor_blocks b join public.question_submissions s on s.author_id=old.id
 where b.blocked_user_id=old.id and b.blocker_id<>old.id on conflict do nothing;
 return old;
end $$;
create function private.contributor_visible(p_author uuid,p_viewer uuid,p_submission uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select private.contributor_visible(p_author,p_viewer) and not exists(select 1 from private.personal_submission_hides where user_id=p_viewer and submission_id=p_submission);
$$;
revoke all on function private.contributor_visible(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.accept_brewing_upvote(p_account uuid,p_session uuid,p_credential text,p_device_hash text,p_submission uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_account_session(p_account,p_session);
  if exists(select 1 from public.question_submissions s where id=p_submission and not private.contributor_visible(s.author_id,p_account,s.id)) then
    raise exception using errcode='42501',message='This contributor is blocked. Unblock them before upvoting.';
  end if;
  return private.accept_upvote_before_blocks(p_account,p_session,p_credential,p_device_hash,p_submission);
end $$;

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
      and private.contributor_visible(s.author_id,v_user,s.id)
      and (p_filter='all' or (p_filter='mine' and s.author_id=v_user)
        or (p_filter='others' and s.author_id is distinct from v_user) or (p_filter='today' and s.submitted_on=v_day))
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
        where status='open' and private.contributor_visible(s.author_id,auth.uid(),s.id) and (s.question_text operator(extensions.%) p_query or s.question_text ilike '%'||replace(replace(replace(btrim(p_query),'\','\\'),'%','\%'),'_','\_')||'%')
      union all
      select q.id,q.question_text,case when q.status='live' then 'today' else 'past-results' end,q.created_at,
        extensions.similarity(q.question_text,p_query) from public.questions q
        where q.status in ('live','archived') and private.question_visible(q.id,auth.uid()) and (q.question_text operator(extensions.%) p_query or q.question_text ilike '%'||replace(replace(replace(btrim(p_query),'\','\\'),'%','\%'),'_','\_')||'%')
    ) hits order by score desc,created_at desc,id limit p_limit) r);
end $$;

create or replace function public.resolve_public_question(p_id uuid,p_kind text default 'question') returns jsonb
language plpgsql security definer set search_path='' as $$
declare v jsonb;
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  v:=private.resolve_before_safety(p_id,p_kind);
  if v is null then return null; end if;
  if v->>'destination'='brewing' then
    if exists(select 1 from public.question_submissions s where s.id=p_id and not private.contributor_visible(s.author_id,auth.uid(),s.id)) then return null; end if;
  elsif not private.question_visible((v->>'id')::uuid,auth.uid()) then return null;
  end if;
  return v;
end $$;

create or replace function public.list_brewing_submissions(p_limit integer default 20,p_before uuid default null)
returns table(id uuid,question_text text,created_at timestamptz,upvote_count bigint,is_own boolean,upvoted_today boolean)
language sql stable security definer set search_path='' as $$
  select s.id,s.question_text,s.created_at,(select count(*) from public.submission_votes v where v.submission_id=s.id),
    coalesce(s.author_id=auth.uid(),false),exists(select 1 from public.submission_votes v where v.submission_id=s.id and v.voter_id=auth.uid() and v.voted_on=(now() at time zone 'utc')::date)
  from public.question_submissions s where s.status='open' and p_limit between 1 and 100 and private.contributor_visible(s.author_id,auth.uid(),s.id)
    and (p_before is null or (s.created_at,s.id)<(select c.created_at,c.id from public.question_submissions c where c.id=p_before))
  order by s.created_at desc,s.id desc limit greatest(0,least(p_limit,100));
$$;

create or replace function private.question_visible(p_question uuid,p_viewer uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from private.suppressed_questions where question_id=p_question)
    and not exists(select 1 from private.personal_question_hides where question_id=p_question and user_id=p_viewer)
    and not exists(select 1 from public.question_submissions s where s.selected_question_id=p_question
      and not private.contributor_visible(s.author_id,p_viewer,s.id));
$$;
