-- Release privacy and an operator-controlled guest-voting policy. Never edit old migrations.
alter table private.runtime_controls add column guest_voting_enabled boolean not null default true;
alter table private.runtime_controls add column guest_voting_message text not null default 'Sign in with your verified email to vote. You can still browse and share questions.'
  check(length(guest_voting_message) between 1 and 500);

create function public.get_voting_policy() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('guest_voting_enabled',guest_voting_enabled,'message',guest_voting_message,'updated_at',updated_at)
 from private.runtime_controls where singleton;
$$;
revoke all on function public.get_voting_policy() from public,anon,authenticated;
grant execute on function public.get_voting_policy() to anon,authenticated;

create table private.account_deletion_jobs(
 id uuid primary key, account_id uuid unique, requested_at timestamptz not null default clock_timestamp(),
 status text not null default 'pending' check(status in ('pending','processing','completed')),
 attempts integer not null default 0, retry_after timestamptz not null default clock_timestamp(),
 lease_until timestamptz, completed_at timestamptz, last_error_code text
);
create table private.device_vote_blocks(
 installation_id uuid not null references public.installations(id), question_id uuid not null references public.questions(id),
 receipt_id uuid not null, accepted_at timestamptz not null, expires_at timestamptz not null,
 primary key(installation_id,question_id)
);
revoke all on private.account_deletion_jobs,private.device_vote_blocks from public,anon,authenticated;

-- A detached vote still contributes to immutable totals, without a surviving device link.
alter table public.votes alter column installation_id drop not null;
alter table public.question_submissions alter column author_id drop not null;
alter table public.question_submissions drop constraint question_submissions_author_id_fkey;
alter table public.question_submissions add constraint question_submissions_author_id_fkey
 foreign key(author_id) references auth.users(id) on delete set null;
alter table private.community_removals alter column moderator_id drop not null;
alter table private.community_removals alter column submitter_id drop not null;

create or replace function private.assert_account_session(p_account uuid,p_session uuid,p_device uuid default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('account-session:'||p_account::text,0));
 if p_account is null or p_session is null or not exists(select 1 from private.account_sessions s
  where s.account_id=p_account and s.session_id=p_session and (p_device is null or s.installation_id=p_device))
  or exists(select 1 from private.account_deletion_jobs where account_id=p_account and status in ('pending','processing')) then
  raise exception using errcode='42501',message='SESSION_REPLACED';
 end if;
end $$;
create function private.prevent_deleted_account_reactivation() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.session_id is not null and exists(select 1 from private.account_deletion_jobs where account_id=new.account_id and status in ('pending','processing')) then
  raise exception using errcode='42501',message='Account deletion is pending.';
 end if;
 return new;
end $$;
create trigger account_sessions_pending_deletion before insert or update on private.account_sessions
 for each row execute function private.prevent_deleted_account_reactivation();

create or replace function private.prevent_vote_mutation() returns trigger language plpgsql security definer set search_path='' as $$
declare erasing text:=current_setting('pulse.erasing_account',true);
begin
 if tg_op='UPDATE' and (to_jsonb(new)-array['account_id','installation_id'])=(to_jsonb(old)-array['account_id','installation_id']) and
  (new.account_id is null or new.account_id is not distinct from old.account_id) and
  (new.installation_id is null or new.installation_id is not distinct from old.installation_id) then
  if erasing is not null and erasing<>'' and new.account_id is null and new.installation_id is null and
   (old.account_id::text=erasing or exists(select 1 from private.account_vote_history h where h.vote_id=old.id and h.account_id::text=erasing)) then return new; end if;
  if current_setting('pulse.privacy_maintenance',true)='on' and new.account_id is not distinct from old.account_id and new.installation_id is null
   and old.accepted_at<clock_timestamp()-interval '30 days' and exists(select 1 from public.questions q where q.id=old.question_id and q.status='archived' and q.results_finalized_at is not null) then return new; end if;
 end if;
 raise exception using errcode='check_violation',message='Accepted votes are immutable.';
end $$;
create or replace function private.prevent_removal_audit_changes() returns trigger language plpgsql security definer set search_path='' as $$
declare erasing text:=current_setting('pulse.erasing_account',true);
begin
 if tg_op='DELETE' and current_setting('pulse.privacy_maintenance',true)='on' and old.removed_at<clock_timestamp()-interval '180 days' then return old; end if;
 if tg_op='UPDATE' and erasing is not null and erasing<>'' and
  (to_jsonb(new)-array['moderator_id','submitter_id','question_text'])=(to_jsonb(old)-array['moderator_id','submitter_id','question_text']) and
  (new.moderator_id is not distinct from old.moderator_id or (new.moderator_id is null and old.moderator_id::text=erasing)) and
  (new.submitter_id is not distinct from old.submitter_id or (new.submitter_id is null and old.submitter_id::text=erasing)) and
  (new.question_text=old.question_text or (old.submitter_id::text=erasing and new.question_text='[Deleted account content]')) then return new; end if;
 raise exception using errcode='42501',message='Removal audit is append-only.';
end $$;

-- Protected paths lock the policy row. A committed operator toggle fences in-flight acceptance.
create function private.enforce_release_vote_policy() returns trigger language plpgsql security definer set search_path='' as $$
declare allowed boolean;
begin
 select guest_voting_enabled into allowed from private.runtime_controls where singleton for share;
 if new.account_id is null and not coalesce(allowed,false) then raise exception using errcode='42501',message='AUTH_REQUIRED'; end if;
 if new.installation_id is null then raise exception using errcode='22023',message='An installation is required for a new vote.'; end if;
 if exists(select 1 from private.device_vote_blocks b where b.installation_id=new.installation_id and b.question_id=new.question_id and b.expires_at>clock_timestamp()) then
  raise exception using errcode='42501',message='This device already voted on this question.';
 end if;
 return new;
end $$;
create trigger votes_00_release_policy before insert on public.votes for each row execute function private.enforce_release_vote_policy();
alter function public.submit_vote(text,uuid,uuid,text,uuid,uuid) set schema private;
revoke all on function private.submit_vote(text,uuid,uuid,text,uuid,uuid) from public,anon,authenticated,service_role;
create function public.submit_vote(p_credential text,p_account_id uuid,p_question_id uuid,p_choice text,p_idempotency_key uuid,p_session_id uuid)
returns table(status text,receipt_id uuid,accepted_choice text,accepted_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare allowed boolean; installation uuid; block private.device_vote_blocks%rowtype;
begin
 select guest_voting_enabled into allowed from private.runtime_controls where singleton for share;
 if p_account_id is null and not coalesce(allowed,false) then
  return query select 'AUTH_REQUIRED'::text,null::uuid,null::text,null::timestamptz;return;
 end if;
 select id into installation from public.installations where token_hash=encode(extensions.digest(convert_to(p_credential,'utf8'),'sha256'),'hex');
 if p_account_id is not null then perform private.assert_account_session(p_account_id,p_session_id,installation); end if;
 select * into block from private.device_vote_blocks where installation_id=installation and question_id=p_question_id and expires_at>clock_timestamp();
 if found then
  return query select 'ALREADY_VOTED'::text,block.receipt_id,null::text,block.accepted_at; return;
 end if;
 return query select * from private.submit_vote(p_credential,p_account_id,p_question_id,p_choice,p_idempotency_key,p_session_id);
end $$;
revoke all on function public.submit_vote(text,uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.submit_vote(text,uuid,uuid,text,uuid,uuid) to service_role;

alter function public.get_device_vote_receipt(text,uuid,text,uuid,uuid) set schema private;
revoke all on function private.get_device_vote_receipt(text,uuid,text,uuid,uuid) from public,anon,authenticated,service_role;
create function public.get_device_vote_receipt(p_credential text,p_account_id uuid,p_device_fingerprint_hash text,p_question_id uuid,p_session_id uuid)
returns table(receipt_id uuid,accepted_choice text,accepted_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare installation uuid;
begin
 return query select * from private.get_device_vote_receipt(p_credential,p_account_id,p_device_fingerprint_hash,p_question_id,p_session_id);
 if found then return; end if;
 select id into installation from public.installations where device_fingerprint_hash=p_device_fingerprint_hash;
 return query select b.receipt_id,null::text,b.accepted_at from private.device_vote_blocks b
  where b.installation_id=installation and b.question_id=p_question_id and b.expires_at>clock_timestamp();
end $$;
revoke all on function public.get_device_vote_receipt(text,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_device_vote_receipt(text,uuid,text,uuid,uuid) to service_role;

create function public.get_account_deletion_status() returns jsonb language plpgsql security definer set search_path='' as $$
declare started timestamptz;
begin
 perform private.assert_current_session();
 select started_at into started from private.account_sessions where account_id=auth.uid();
 return jsonb_build_object('requires_reauthentication',started<clock_timestamp()-interval '10 minutes');
end $$;
grant execute on function public.get_account_deletion_status() to authenticated;

create function public.request_account_deletion(p_account uuid,p_session uuid,p_device_hash text,p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare job uuid; started timestamptz; device_id uuid;
begin
 -- Same lock ordering as role management: account lease before shared role-admin serialization.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('account-session:'||p_account::text,0));
 perform private.assert_account_session(p_account,p_session);
 select started_at,installation_id into started,device_id from private.account_sessions where account_id=p_account;
 if started<clock_timestamp()-interval '10 minutes' then raise exception using errcode='42501',message='Sign in again before deleting your account.'; end if;
 if not exists(select 1 from public.installations where id=device_id and device_fingerprint_hash=p_device_hash) then raise exception using errcode='42501',message='Account device mismatch.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('community-role-admin',0));
 if exists(select 1 from private.community_roles where user_id=p_account and role='admin') and not exists(
  select 1 from private.community_roles r join auth.users u on u.id=r.user_id where r.role='admin' and r.user_id<>p_account
   and not exists(select 1 from private.account_deletion_jobs j where j.account_id=r.user_id and j.status in ('pending','processing'))) then
  raise exception using errcode='42501',message='Appoint another Admin before deleting your account.';
 end if;
 insert into private.account_deletion_jobs(id,account_id) values(p_request,p_account)
  on conflict(account_id) do nothing returning id into job;
 if job is null then raise exception using errcode='42501',message='Account deletion is already pending.'; end if;
 return job;
end $$;

-- Auth deletion (including trusted dashboard deletion) invokes privacy cleanup in the SAME transaction.
create function private.erase_account_before_auth_delete() returns trigger language plpgsql security definer set search_path='' as $$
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
 delete from public.question_submissions where author_id=old.id and status<>'selected';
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
create trigger pulse_erase_account before delete on auth.users for each row execute function private.erase_account_before_auth_delete();

create function public.claim_account_deletion_jobs(p_limit integer default 10)
returns table(id uuid,account_id uuid) language plpgsql security definer set search_path='' as $$
begin
 return query update private.account_deletion_jobs j set status='processing',attempts=j.attempts+1,lease_until=clock_timestamp()+interval '5 minutes'
 where j.id in(select q.id from private.account_deletion_jobs q where q.account_id is not null and q.status in ('pending','processing')
  and q.retry_after<=clock_timestamp() and (q.lease_until is null or q.lease_until<clock_timestamp()) order by q.requested_at for update skip locked limit greatest(1,least(p_limit,20)))
 returning j.id,j.account_id;
end $$;
create function public.finish_account_deletion_job(p_job uuid,p_success boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_success then
  update private.account_deletion_jobs j set status='completed',account_id=null,completed_at=clock_timestamp(),lease_until=null,last_error_code=null
  where j.id=p_job and not exists(select 1 from auth.users u where u.id=j.account_id);
 else
  update private.account_deletion_jobs set status='pending',lease_until=null,retry_after=clock_timestamp()+interval '1 minute',last_error_code='AUTH_DELETE_RETRY'
  where id=p_job and status<>'completed';
 end if;
end $$;

create function private.purge_release_privacy_records() returns void language plpgsql security definer set search_path='' as $$
begin
 perform set_config('pulse.privacy_maintenance','on',true);
 delete from private.device_vote_blocks where expires_at<=clock_timestamp();
 delete from private.device_upvote_allowance where voted_on<(clock_timestamp() at time zone 'utc')::date;
 delete from private.auth_ceremonies where created_at<clock_timestamp()-interval '30 days';
 delete from private.vote_idempotency i using public.votes v where i.vote_id=v.id and v.accepted_at<clock_timestamp()-interval '30 days';
 update public.votes v set installation_id=null where v.installation_id is not null and v.accepted_at<clock_timestamp()-interval '30 days'
  and exists(select 1 from public.questions q where q.id=v.question_id and q.status='archived' and q.results_finalized_at is not null);
 delete from private.community_removals where removed_at<clock_timestamp()-interval '180 days';
 delete from private.account_deletion_jobs where status='completed' and completed_at<clock_timestamp()-interval '30 days';
 delete from private.vote_rate_limits where window_started_at<clock_timestamp()-interval '1 day';
 -- Do not delete devices still referenced by account sessions/history or pending security state.
 delete from public.installations i where i.last_seen_at<clock_timestamp()-interval '180 days'
  and not exists(select 1 from public.votes where installation_id=i.id)
  and not exists(select 1 from private.account_sessions where installation_id=i.id)
  and not exists(select 1 from private.account_devices where installation_id=i.id)
  and not exists(select 1 from private.auth_ceremonies where installation_id=i.id)
  and not exists(select 1 from private.signup_import_entitlements where installation_id=i.id)
  and not exists(select 1 from private.device_upvote_allowance where installation_id=i.id)
  and not exists(select 1 from private.device_vote_blocks where installation_id=i.id)
  and not exists(select 1 from private.history_merge_audit where installation_id=i.id);
 perform set_config('pulse.privacy_maintenance','off',true);
end $$;

revoke all on function public.request_account_deletion(uuid,uuid,text,uuid),public.claim_account_deletion_jobs(integer),public.finish_account_deletion_job(uuid,boolean) from public,anon,authenticated;
grant execute on function public.request_account_deletion(uuid,uuid,text,uuid),public.claim_account_deletion_jobs(integer),public.finish_account_deletion_job(uuid,boolean) to service_role;
revoke all on function private.prevent_deleted_account_reactivation(),private.enforce_release_vote_policy(),private.erase_account_before_auth_delete(),private.purge_release_privacy_records() from public,anon,authenticated,service_role;
select cron.schedule('pulse-privacy-retention','15 0 * * *',$$select private.purge_release_privacy_records();$$);
notify pgrst,'reload schema';
