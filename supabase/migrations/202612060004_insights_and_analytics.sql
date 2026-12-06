-- Private account insights plus optional, bounded first-party engagement metrics.
-- No email, account, installation, question or answer identifiers enter engagement records.
create table private.engagement_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp()+interval '24 hours',
  event_count integer not null default 0 check(event_count between 0 and 500),
  active_ms bigint not null default 0 check(active_ms between 0 and 86400000)
);
create table private.engagement_batches (
  session_id uuid not null references private.engagement_sessions(id) on delete cascade,
  batch_id uuid not null,
  payload_hash text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(session_id,batch_id)
);
create table private.engagement_events (
  session_id uuid not null references private.engagement_sessions(id) on delete cascade,
  batch_id uuid not null,
  ordinal smallint not null,
  event_name text not null,
  screen text not null,
  channel text not null,
  duration_ms integer not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(session_id,batch_id,ordinal)
);
create index engagement_event_retention on private.engagement_events(created_at);
create table private.engagement_controls (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default true,
  max_sessions_per_minute integer not null default 120 check(max_sessions_per_minute between 1 and 100000),
  window_started timestamptz not null default clock_timestamp(),
  issued integer not null default 0
);
insert into private.engagement_controls(singleton) values(true);
revoke all on private.engagement_sessions,private.engagement_batches,private.engagement_events,private.engagement_controls from public,anon,authenticated;

create function public.begin_engagement_session(p_consent_version text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_token text; v_id uuid; c private.engagement_controls%rowtype; v_now timestamptz:=clock_timestamp();
begin
  if p_consent_version is distinct from '2026-12-06' then raise exception using errcode='22023',message='Current analytics consent is required.'; end if;
  select * into c from private.engagement_controls where singleton for update;
  if not c.enabled then raise exception using errcode='42501',message='Engagement collection is disabled.'; end if;
  if c.window_started<v_now-interval '1 minute' then
    update private.engagement_controls set window_started=v_now,issued=1 where singleton;
  elsif c.issued>=c.max_sessions_per_minute then
    raise exception using errcode='P0001',message='Engagement collection is busy.';
  else update private.engagement_controls set issued=issued+1 where singleton; end if;
  v_token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.engagement_sessions(token_hash)
    values(encode(extensions.digest(convert_to(v_token,'utf8'),'sha256'),'hex')) returning id into v_id;
  return jsonb_build_object('token',v_token,'expires_at',v_now+interval '24 hours');
end $$;

create function private.valid_engagement_event(p jsonb)
returns boolean language sql immutable set search_path='' as $$
  select jsonb_typeof(p)='object'
    and not exists(select 1 from jsonb_object_keys(p) k where k not in ('event','screen','channel','duration_ms'))
    and p->>'event' in ('app_open','screen_view','active_time','share_opened','share_cancelled','copy_link','vote_attempt','vote_accepted','question_submitted','upvote_accepted')
    and p->>'screen' in ('today','brewing','results','my-pulse','account','settings','about','ask','moderation','announcements','admin','other')
    and coalesce(p->>'channel','none') in ('none','native','copy','whatsapp','telegram','x','instagram','facebook')
    and jsonb_typeof(p->'duration_ms')='number'
    and (p->>'duration_ms') ~ '^\d{1,5}$'
    and (p->>'duration_ms')::integer between 0 and 60000
    and ((p->>'event'='active_time' and (p->>'duration_ms')::integer>0) or (p->>'event'<>'active_time' and (p->>'duration_ms')::integer=0));
$$;
create function public.record_engagement_batch(p_token text,p_batch uuid,p_events jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.engagement_sessions%rowtype; v_hash text; v_old text; v_count integer; v_ms integer;
begin
  if not exists(select 1 from private.engagement_controls where singleton and enabled) then raise exception using errcode='42501',message='Engagement collection is disabled.'; end if;
  if p_token is null or p_token!~'^[a-f0-9]{64}$' or p_batch is null or jsonb_typeof(p_events)<>'array'
    or octet_length(p_events::text)>8192 then raise exception using errcode='22023',message='Invalid engagement batch.'; end if;
  v_count:=jsonb_array_length(p_events);
  if v_count not between 1 and 20 or exists(select 1 from jsonb_array_elements(p_events) e where private.valid_engagement_event(e) is distinct from true) then
    raise exception using errcode='22023',message='Invalid engagement batch.';
  end if;
  select * into s from private.engagement_sessions
    where token_hash=encode(extensions.digest(convert_to(p_token,'utf8'),'sha256'),'hex') for update;
  if not found or s.expires_at<=clock_timestamp() then raise exception using errcode='42501',message='Engagement session expired.'; end if;
  v_hash:=encode(extensions.digest(convert_to(p_events::text,'utf8'),'sha256'),'hex');
  select payload_hash into v_old from private.engagement_batches where session_id=s.id and batch_id=p_batch;
  if found then
    if v_old<>v_hash then raise exception using errcode='22023',message='Engagement batch conflict.'; end if;
    return jsonb_build_object('accepted',v_count,'replayed',true);
  end if;
  select coalesce(sum((e->>'duration_ms')::integer),0) into v_ms from jsonb_array_elements(p_events) e;
  if s.event_count+v_count>500 or s.active_ms+v_ms>86400000 or v_ms>300000 then
    raise exception using errcode='P0001',message='Engagement session limit reached.';
  end if;
  insert into private.engagement_batches values(s.id,p_batch,v_hash,clock_timestamp());
  insert into private.engagement_events(session_id,batch_id,ordinal,event_name,screen,channel,duration_ms)
    select s.id,p_batch,ord::smallint,e->>'event',e->>'screen',coalesce(e->>'channel','none'),(e->>'duration_ms')::integer
    from jsonb_array_elements(p_events) with ordinality t(e,ord);
  update private.engagement_sessions set event_count=event_count+v_count,active_ms=active_ms+v_ms where id=s.id;
  return jsonb_build_object('accepted',v_count,'replayed',false);
end $$;
create function public.erase_engagement_session(p_token text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_token is null or p_token!~'^[a-f0-9]{64}$' then raise exception using errcode='22023',message='Invalid engagement capability.'; end if;
  -- Possession of this random capability can erase only that non-account-linked session.
  delete from private.engagement_sessions where token_hash=encode(extensions.digest(convert_to(p_token,'utf8'),'sha256'),'hex');
end $$;
revoke all on function public.begin_engagement_session(text),public.record_engagement_batch(text,uuid,jsonb),public.erase_engagement_session(text) from public,anon,authenticated;
grant execute on function public.begin_engagement_session(text),public.record_engagement_batch(text,uuid,jsonb),public.erase_engagement_session(text) to service_role;

create function private.prune_engagement_data() returns void language plpgsql security definer set search_path='' as $$
begin
  delete from private.engagement_events where created_at<clock_timestamp()-interval '14 days';
  delete from private.engagement_batches where created_at<clock_timestamp()-interval '14 days';
  delete from private.engagement_sessions where created_at<clock_timestamp()-interval '30 days';
end $$;
revoke all on function private.prune_engagement_data() from public,anon,authenticated;
select cron.schedule('pulse-engagement-retention','27 3 * * *',$$select private.prune_engagement_data();$$);

create function public.engagement_summary(p_days integer default 14)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_current_session();
  if not exists(select 1 from private.community_roles where user_id=auth.uid() and role='admin') then raise exception using errcode='42501',message='Admin access is required.'; end if;
  if p_days not between 1 and 14 then raise exception 'Choose 1 to 14 days.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
    select (created_at at time zone 'utc')::date as day,event_name,screen,channel,
      count(*) as event_count,sum(duration_ms) as foreground_active_ms
    from private.engagement_events where created_at>=clock_timestamp()-make_interval(days=>p_days)
    group by 1,2,3,4 order by 1 desc,2,3,4) r);
end $$;
revoke all on function public.engagement_summary(integer) from public,anon,authenticated;
grant execute on function public.engagement_summary(integer) to authenticated;

create function public.my_pulse_insights(p_days integer default 30)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_start date; v_timeline jsonb; v_answers jsonb; v_totals jsonb; v_comparisons jsonb;
begin
  perform private.assert_current_session();
  if p_days not in (7,30,90) then raise exception using errcode='22023',message='Choose a 7, 30 or 90 day range.'; end if;
  v_start:=(clock_timestamp() at time zone 'utc')::date-(p_days-1);
  with owned as (
    select q.asked_on,v.choice,r.result from private.account_vote_history h
    join public.votes v on v.id=h.vote_id join public.questions q on q.id=v.question_id
    left join public.question_results r on r.question_id=q.id and r.finalized_at=q.results_finalized_at and q.status='archived'
    where h.account_id=v_user and q.asked_on>=v_start
  ) select jsonb_build_object('yes',count(*) filter(where choice='YES'),'no',count(*) filter(where choice='NO'),
    'answered',count(*),'eligible',count(*) filter(where result in ('YES','NO')),'aligned',count(*) filter(where result=choice)) into v_answers from owned;
  with days as (select d::date as day from generate_series(v_start::timestamp,((clock_timestamp() at time zone 'utc')::date)::timestamp,interval '1 day') d),
  answers as (select q.asked_on as day,count(*) as n from private.account_vote_history h join public.votes v on v.id=h.vote_id join public.questions q on q.id=v.question_id where h.account_id=v_user and q.asked_on>=v_start group by 1),
  supports as (select voted_on as day,count(*) as n from public.submission_votes where voter_id=v_user and voted_on>=v_start group by 1),
  asks as (select submitted_on as day,count(*) as n from public.question_submissions where author_id=v_user and submitted_on>=v_start group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'answers',coalesce(a.n,0),'upvotes',coalesce(s.n,0),'questions',coalesce(q.n,0)) order by d.day),'[]') into v_timeline
  from days d left join answers a on a.day=d.day left join supports s on s.day=d.day left join asks q on q.day=d.day;
  select jsonb_build_object('upvotes',(select count(*) from public.submission_votes where voter_id=v_user and voted_on>=v_start),
    'questions',(select count(*) from public.question_submissions where author_id=v_user and submitted_on>=v_start),
    'selected',(select count(*) from public.question_submissions where author_id=v_user and status='selected' and submitted_on>=v_start)) into v_totals;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]') into v_comparisons from (
    select q.id,q.question_text,q.asked_on,v.choice,r.yes_count,r.no_count,r.total_votes,r.result
    from private.account_vote_history h join public.votes v on v.id=h.vote_id
    join public.questions q on q.id=v.question_id join public.question_results r on r.question_id=q.id
      and r.finalized_at=q.results_finalized_at and q.status='archived'
    where h.account_id=v_user and q.asked_on>=v_start
    order by q.asked_on desc,q.id desc limit 10) r;
  return jsonb_build_object('days',p_days,'starts_on',v_start,'answers',v_answers,'totals',v_totals,'timeline',v_timeline,'comparisons',v_comparisons);
end $$;
revoke all on function public.my_pulse_insights(integer) from public,anon,authenticated;
grant execute on function public.my_pulse_insights(integer) to authenticated;
notify pgrst,'reload schema';
