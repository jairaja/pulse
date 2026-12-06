-- Standard Google Play Integrity: action-bound, expiring, one-use server challenges.
create table private.device_attestation_policy (
  singleton boolean primary key default true check(singleton),
  android_mode text not null default 'off' check(android_mode in ('off','required')),
  cloud_project_number text,
  package_name text not null default 'com.pulse.worldtoday',
  certificate_sha256 text[] not null default '{}',
  minimum_version_code bigint not null default 1 check(minimum_version_code>0),
  require_licensed boolean not null default true,
  require_strong_integrity boolean not null default false,
  challenge_limit_per_minute integer not null default 300 check(challenge_limit_per_minute between 1 and 100000),
  updated_at timestamptz not null default clock_timestamp(),
  check(android_mode='off' or (cloud_project_number is not null and cloud_project_number ~ '^[0-9]{6,30}$' and cardinality(certificate_sha256)>0)),
  check(length(package_name) between 3 and 200)
);
insert into private.device_attestation_policy(singleton) values(true);
create table private.device_attestation_challenges (
  id uuid primary key,
  credential_hash text not null check(length(credential_hash)=64),
  device_hash text not null check(length(device_hash)=64),
  account_id uuid references auth.users(id) on delete cascade,
  session_id uuid,
  purpose text not null check(purpose in ('vote','submit','upvote','login','delete-account')),
  binding text not null check(binding ~ '^[a-f0-9]{64}$'),
  request_hash text not null check(request_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp()+interval '2 minutes',
  consumed_at timestamptz,
  check((account_id is null)=(session_id is null))
);
create index device_attestation_device_time on private.device_attestation_challenges(device_hash,created_at desc);
create table private.device_attestation_budget (
  bucket timestamptz primary key, issued integer not null check(issued>0)
);
revoke all on private.device_attestation_policy, private.device_attestation_challenges,private.device_attestation_budget from public,anon,authenticated;

create function public.get_device_attestation_policy() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('android_mode',android_mode,'cloud_project_number',cloud_project_number,
    'ios_mode',case when android_mode='required' then 'blocked_pending_app_attest' else 'not_implemented' end)
  from private.device_attestation_policy where singleton;
$$;
revoke all on function public.get_device_attestation_policy() from public;
grant execute on function public.get_device_attestation_policy() to anon,authenticated;
create function public.get_device_attestation_server_policy() returns jsonb
language sql stable security definer set search_path='' as $$
  select to_jsonb(p) from private.device_attestation_policy p where singleton;
$$;
revoke all on function public.get_device_attestation_server_policy() from public,anon,authenticated;
grant execute on function public.get_device_attestation_server_policy() to service_role;

create function public.issue_device_attestation_challenge(p_id uuid,p_credential_hash text,p_device_hash text,
  p_account uuid,p_session uuid,p_purpose text,p_binding text,p_request_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_now timestamptz:=clock_timestamp(); v_mode text; v_limit integer; v_issued integer;
begin
  select android_mode,challenge_limit_per_minute into v_mode,v_limit from private.device_attestation_policy where singleton for share;
  if v_mode is distinct from 'required' then raise exception 'Android attestation is not enabled.'; end if;
  if p_id is null or p_credential_hash !~ '^[a-f0-9]{64}$' or p_device_hash !~ '^[a-f0-9]{64}$'
    or p_binding !~ '^[a-f0-9]{64}$' or p_request_hash !~ '^[a-f0-9]{64}$'
    or p_purpose not in ('vote','submit','upvote','login','delete-account')
    or (p_account is null)<>(p_session is null) then raise exception 'Invalid attestation challenge.'; end if;
  if p_account is null then
    if p_purpose<>'vote' or not (select guest_voting_enabled from private.runtime_controls where singleton) then
      raise exception using errcode='42501',message='Sign in to continue.';
    end if;
  elsif p_purpose<>'login' then perform private.assert_account_session(p_account,p_session); end if;
  perform pg_advisory_xact_lock(hashtextextended('integrity-challenge:'||p_device_hash,0));
  if (select count(*) from private.device_attestation_challenges where device_hash=p_device_hash and created_at>v_now-interval '1 hour')>=30 then
    raise exception using errcode='P0001',message='Wait before requesting another device check.';
  end if;
  -- Client-generated identifiers are not trusted rate-limit identities. A bounded global budget
  -- also caps challenge/decode work when an attacker rotates every supplied identifier.
  insert into private.device_attestation_budget as b(bucket,issued) values(date_trunc('minute',v_now),1)
    on conflict(bucket) do update set issued=b.issued+1
      where b.issued<v_limit returning issued into v_issued;
  if v_issued is null then raise exception using errcode='P0001',message='Device verification is busy. Please retry shortly.'; end if;
  delete from private.device_attestation_budget where bucket<v_now-interval '1 day';
  delete from private.device_attestation_challenges where expires_at<v_now-interval '1 day';
  insert into private.device_attestation_challenges(id,credential_hash,device_hash,account_id,session_id,purpose,binding,request_hash,expires_at)
    values(p_id,p_credential_hash,p_device_hash,p_account,p_session,p_purpose,p_binding,p_request_hash,v_now+interval '2 minutes');
  return jsonb_build_object('challenge_id',p_id,'request_hash',p_request_hash,'expires_at',v_now+interval '2 minutes');
end $$;
create function public.get_device_attestation_challenge(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(c) from private.device_attestation_challenges c
 where id=p_id and consumed_at is null and expires_at>clock_timestamp();
$$;
create function public.consume_device_attestation_challenge(p_id uuid,p_credential_hash text,p_device_hash text,
 p_account uuid,p_session uuid,p_purpose text,p_binding text,p_request_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update private.device_attestation_challenges set consumed_at=clock_timestamp()
  where id=p_id and consumed_at is null and expires_at>clock_timestamp()
    and credential_hash=p_credential_hash and device_hash=p_device_hash
    and account_id is not distinct from p_account and session_id is not distinct from p_session
    and purpose=p_purpose and binding=p_binding and request_hash=p_request_hash;
  return found;
end $$;
revoke all on function public.issue_device_attestation_challenge(uuid,text,text,uuid,uuid,text,text,text),
 public.get_device_attestation_challenge(uuid),public.consume_device_attestation_challenge(uuid,text,text,uuid,uuid,text,text,text)
 from public,anon,authenticated;
grant execute on function public.issue_device_attestation_challenge(uuid,text,text,uuid,uuid,text,text,text),
 public.get_device_attestation_challenge(uuid),public.consume_device_attestation_challenge(uuid,text,text,uuid,uuid,text,text,text) to service_role;
comment on table private.device_attestation_challenges is 'Short-lived verification evidence, purged after expiry plus one day during issuance. No raw integrity tokens or permanent hardware identity.';
notify pgrst,'reload schema';
