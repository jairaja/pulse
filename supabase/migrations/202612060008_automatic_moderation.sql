-- Durable revision-specific work; model outages never publish unchecked content.
create table private.moderation_jobs (
 submission_id uuid primary key references public.question_submissions(id) on delete cascade,
 revision integer not null, state text not null default 'queued' check(state in ('queued','processing','human','done')),
 attempts integer not null default 0, retry_at timestamptz not null default now(), lease uuid,
 updated_at timestamptz not null default now()
);
revoke all on private.moderation_jobs from public,anon,authenticated;
create function private.enqueue_moderation() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='pending' then
  insert into private.moderation_jobs(submission_id,revision) values(new.id,new.revision)
  on conflict(submission_id) do update set revision=excluded.revision,state='queued',attempts=0,retry_at=clock_timestamp(),lease=null
   where private.moderation_jobs.revision<>excluded.revision;
 end if;
 return new;
end $$;
create trigger enqueue_moderation after insert or update of revision,status on public.question_submissions for each row execute function private.enqueue_moderation();
insert into private.moderation_jobs(submission_id,revision) select id,revision from public.question_submissions where status='pending';
create function public.claim_moderation_jobs(p_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 with candidates as (
  select j.submission_id from private.moderation_jobs j join public.question_submissions s on s.id=j.submission_id and s.revision=j.revision
  where s.status='pending' and j.state in ('queued','processing') and j.retry_at<=clock_timestamp() and (p_id is null or j.submission_id=p_id)
  order by j.retry_at,j.submission_id for update of j skip locked limit 5
 ), claimed as (
  update private.moderation_jobs j set state='processing',attempts=attempts+1,lease=gen_random_uuid(),retry_at=clock_timestamp()+interval '2 minutes'
  where j.submission_id in(select submission_id from candidates) returning j.*
 ) select coalesce(jsonb_agg(jsonb_build_object('id',j.submission_id,'revision',j.revision,'lease',j.lease,'text',s.question_text)),'[]') into result
 from claimed j join public.question_submissions s on s.id=j.submission_id;
 return result;
end $$;
create function public.finish_moderation_job(p_id uuid,p_revision integer,p_lease uuid,p_outcome text) returns boolean
language plpgsql security definer set search_path='' as $$
declare j private.moderation_jobs%rowtype;
begin
 if p_outcome is null or p_outcome not in ('pass','human','retry') then raise exception 'Invalid moderation outcome.'; end if;
 perform pg_catalog.pg_advisory_xact_lock_shared(70757365);
 perform 1 from public.question_submissions where id=p_id for update;
 select * into j from private.moderation_jobs where submission_id=p_id for update;
 if not found or j.revision<>p_revision or j.lease is distinct from p_lease or j.state<>'processing' then return false; end if;
 if not exists(select 1 from public.question_submissions where id=p_id and revision=p_revision and status='pending') then
  update private.moderation_jobs set state='done',lease=null where submission_id=p_id; return false;
 end if;
 if p_outcome='pass' then
  perform public.review_brewing_submission(p_id,p_revision,true,'Automated safety triage passed; omni-moderation-latest policy v2.');
 end if;
 update private.moderation_jobs set state=case when p_outcome='pass' then 'done' when p_outcome='human' or j.attempts>=5 then 'human' else 'queued' end,
 lease=null,retry_at=clock_timestamp()+make_interval(secs=>least(3600,60*(2^least(j.attempts,5))::integer)),updated_at=clock_timestamp() where submission_id=p_id;
 return p_outcome='pass';
end $$;
revoke all on function private.enqueue_moderation() from public,anon,authenticated,service_role;
revoke all on function public.claim_moderation_jobs(uuid),public.finish_moderation_job(uuid,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_moderation_jobs(uuid),public.finish_moderation_job(uuid,integer,uuid,text) to service_role;
notify pgrst,'reload schema';
