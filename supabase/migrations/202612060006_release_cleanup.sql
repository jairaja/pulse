-- A blocked contributor deleting their account must not make their old selected text reappear.
-- Preserve only the viewer's question preference, not a reference to the deleted identity.
create table private.personal_question_hides (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  primary key(user_id,question_id)
);
revoke all on private.personal_question_hides from public,anon,authenticated;
create function private.preserve_blocked_question_preferences() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.personal_question_hides(user_id,question_id)
  select b.blocker_id,s.selected_question_id from private.contributor_blocks b
    join public.question_submissions s on s.author_id=old.id and s.selected_question_id is not null
    where b.blocked_user_id=old.id and b.blocker_id<>old.id
  on conflict do nothing;
  return old;
end $$;
create trigger aa_preserve_blocked_questions before delete on auth.users
for each row execute function private.preserve_blocked_question_preferences();
create or replace function private.question_visible(p_question uuid,p_viewer uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from private.suppressed_questions where question_id=p_question)
    and not exists(select 1 from private.personal_question_hides where question_id=p_question and user_id=p_viewer)
    and not exists(select 1 from public.question_submissions s where s.selected_question_id=p_question
      and not private.contributor_visible(s.author_id,p_viewer));
$$;
revoke all on function private.preserve_blocked_question_preferences() from public,anon,authenticated,service_role;

-- Schedules are required for the stated retention bounds, rather than relying on future writes.
select cron.schedule('pulse-community-safety-retention','35 3 * * *',$$select private.purge_community_safety_records();$$);
create function private.prune_release_message_and_integrity_records() returns void
language plpgsql security definer set search_path='' as $$
begin
  delete from private.announcement_audit where created_at<clock_timestamp()-interval '365 days';
  delete from private.submission_reviews where created_at<clock_timestamp()-interval '180 days';
  delete from private.device_attestation_challenges where expires_at<clock_timestamp()-interval '1 day';
  delete from private.device_attestation_budget where bucket<clock_timestamp()-interval '1 day';
end $$;
revoke all on function private.prune_release_message_and_integrity_records() from public,anon,authenticated,service_role;
select cron.schedule('pulse-message-integrity-retention','45 3 * * *',$$select private.prune_release_message_and_integrity_records();$$);
notify pgrst,'reload schema';
