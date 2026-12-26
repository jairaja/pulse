# Initial release: implementation, deployment and remaining gates

Latest decisions: [Report/downvotes, eight-language Announcements, reactivation, push and AI setup](participation-push-and-ai.md). The 16+ policy remains in effect.

Current follow-up: [community retention, compact settings, automatic moderation and iOS setup](follow-up-answers.md). Apply migrations 007/008 after the six initial migrations; account deletion now preserves submitted questions and Brewing support without attribution.

Updated 6 December 2026. **Publish Android and iOS together.** This branch is implementation for review, not approval to release or a record of hosted deployment. Read [the owner checklist](launch-checklist.md) in order.

## What this change adds

- Account deletion with fresh OTP/CAPTCHA, a durable retry job, account/device-history erasure and narrowly retained same-day device duplicate protection. Accepted answers and final totals remain unchanged; account/device links are scrubbed.
- Community rules/age declaration, reporting, personal contributor blocks, a private Moderator report queue, and audited Admin management of Moderator access. Staff cannot schedule or choose the community winner.
- A Home bell and Announcements list/detail, manual refresh, foreground/reconnect polling, neutral guest presentation and account-backed revision-aware read/unread state. Admins author private drafts, provide ten translations, schedule/publish or withdraw them.
- My Pulse activity/answer/comparison charts, explicit opt-in first-party engagement events with withdrawal, Admin aggregate insight, public share cards and supported social intents. Opening a share sheet is not proof that someone posted externally.
- Draft privacy/terms/deletion/support pages shared by app/website, a first-use self-declaration, icon/splash assets, store build configuration and a stricter validation workflow. The incident runbook's unresolved merge markers and contradictory monitoring instructions are fixed.
- Server-issued and server-verified Android Play Integrity challenges. See [the precise enforcement boundary and setup](../android-attestation-rollout.md).
- A server-owned switch to require verified-account daily votes without changing the mobile binary.

## Still required before public release

1. Implement and physically validate **iOS App Attest**. Required Android enforcement currently rejects unverified iOS writes too; accepting an arbitrary `platform=ios` flag would be a bypass. Default `off` is a development setting with no attestation assurance.
2. Complete translation/native review for new static messages listed in `lib/locales/pending-release.json`; English fallback is explicit. Review question translations and policy languages for launch markets. AI translation automation is not silently assumed to exist.
3. Supply the individual operator's real legal name, approve policies/audience/retention with appropriate advice, and provision the attended support inbox. BetterWorld/BetterWorldApps is not yet a registered legal operator. Proposed initial age: **16+**; self-declaration does not prove age or remove duties toward 16–17-year-olds.
4. Configure hosted test services, deletion retries, Play/Apple accounts, distribution, monitoring and production backups. Run the hosted/physical-device acceptance plan, including actual provider failures, midnight and restore drills.
5. Obtain both store approvals, review evidence for the exact release commit, then publish both listings under the owner's joint release decision. Store processing may make exact-to-the-second availability impossible; do not publicly launch one platform while the other is still awaiting approval.
6. Resolve/review the six remaining transitive dependency advisory entries recorded in [validation](validation.md), tracked as T26. Compatible audit fixes were applied; forcing an Expo SDK downgrade or untested major upgrade is not a safe substitute for a reviewed fix.

## Deployment: hosted test project first

These steps affect **the explicitly selected hosted Supabase project**, not local Docker. Local Docker is for disposable migration/tests only. Production gets a separate project/configuration later. Never run `db reset` or development seeds against production.

1. Merge/review the PR and pull the resulting main commit. In the repository root run `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test:security`, `npm run verify:database`, and `npm run verify:operations`.
2. In Supabase Dashboard choose **PulseAppDevelopment**, record its project ref, and confirm its URL matches the test app. Previous messages used `vhijucbgagshbydhjvlz`; check the actual dashboard rather than assuming a currently linked CLI is correct.
3. In a root terminal run `npx supabase login`, then `npx supabase link --project-ref YOUR_TEST_PROJECT_REF`. Enter the database password when prompted. Run `npx supabase migration list` and `npx supabase db push --dry-run`. Confirm all six `202612060001`–`202612060006` migrations are proposed and the preceding history agrees. Stop and investigate a mismatch; do not repair history blindly.
4. Export/back up test data if needed. Run `npx supabase db push`. In SQL Editor inspect `select jobname,schedule,active from cron.job order by jobname;`. The daily finalizer must run at `0 0 * * *`; retention jobs are separate, not noon rollover jobs.
5. Open **Edge Functions → Secrets** in this test project. Keep existing CAPTCHA/signing/device-pepper secrets stable. Add `ACCOUNT_DELETION_WORKER_SECRET` as a cryptographically random value of at least 32 characters. Never prefix a server secret `EXPO_PUBLIC_`, commit it or paste it into chat. Add Google credentials only when following the Android setup guide. Optional AI worker uses `MODERATION_WORKER_SECRET` and `OPENAI_API_KEY`.
6. From the root deploy each function to the same explicit project:

   ```sh
   npx supabase functions deploy account --project-ref YOUR_TEST_PROJECT_REF
   npx supabase functions deploy vote --project-ref YOUR_TEST_PROJECT_REF
   npx supabase functions deploy community-action --project-ref YOUR_TEST_PROJECT_REF
   npx supabase functions deploy account-deletion --project-ref YOUR_TEST_PROJECT_REF
   npx supabase functions deploy device-attestation --project-ref YOUR_TEST_PROJECT_REF
   npx supabase functions deploy engagement --project-ref YOUR_TEST_PROJECT_REF
   npx supabase functions deploy operational-health --project-ref YOUR_TEST_PROJECT_REF
   npx supabase functions deploy moderate-submissions --project-ref YOUR_TEST_PROJECT_REF
   ```

   Function JWT verification is deliberately performed inside handlers according to `supabase/config.toml`. Keeping the CLI invocation rooted in this checkout applies that configuration. Optional moderation must stay private behind its worker secret. Check deployment logs; a function appearing in the list does not prove its secrets or database calls work.

7. Configure deletion retries: GitHub repository **Settings → Environments**, create `pulse-test`, add environment secret `PULSE_DELETION_ENDPOINT=https://YOUR_TEST_PROJECT_REF.supabase.co/functions/v1/account-deletion` and the matching `ACCOUNT_DELETION_WORKER_SECRET`. In **Actions → Retry account deletion jobs**, run the workflow manually with `pulse-test`. It returns counts only. The scheduled path targets `pulse-production` and is disabled until the repository Actions variable `PULSE_DELETION_RETRIES_ENABLED` is `true`. Create/test that environment's separate credentials before enabling it. Every five minutes is best effort and may be delayed by GitHub; use an independently monitored reliable scheduler if this delay is unacceptable. Alert on old pending jobs; the workflow is not a deletion SLA.
8. Bootstrap the first Admin using the private SQL below. Sign out/in and open Settings. Accept community rules, submit a test question, publish through the review queue, use another account to upvote, report/block it, appoint/revoke a Moderator, and publish/withdraw a translated Announcement. Ordinary users must be denied the same administrative RPCs.
9. Build a **new native preview** after installing dependencies; the integrity/sharing native modules cannot be added to an installed APK through a Metro refresh. Use the existing preview profile, then move Android attestation tests to a Play-distributed internal build. Test iOS using a signed physical-device build/TestFlight when Apple enrolment is complete.
10. Exercise account deletion after an accepted daily vote: reauthenticate, delete, verify account history/preferences/auth user disappear, aggregates stay unchanged and that recognized device gets an already-voted status until next 00:00 UTC. Test a provider failure followed by retry completion, a deleted author who was blocked, an Admin with no successor, and response loss. Inspect only your synthetic test accounts.
11. Run [the app and website plans](../test-plans/README.md), [the release additions](testing.md), and [the production checklist](launch-checklist.md). Do not copy test votes or development seeds to production.

### Initial Admin and controlled recovery

The person must first create and verify a real Pulse account. Use a trusted project-owner SQL session, replacing the email. Confirm the query targets exactly one account. This is a privileged bootstrap/recovery procedure, not an action available to normal clients or Moderators.

```sql
begin;
insert into private.community_roles(user_id,role)
select id,'admin' from auth.users
where lower(email)=lower('YOUR_VERIFIED_OWNER_EMAIL')
  and email_confirmed_at is not null
on conflict(user_id) do update set role='admin';
-- Inspect the result before committing; rollback if it is not the intended account.
select r.user_id,u.email,r.role from private.community_roles r join auth.users u on u.id=r.user_id;
commit;
```

Use the same privileged procedure to add a successor Admin before the current sole Admin requests deletion. The app's Moderator-management screen cannot create/demote Admins or remove the last Admin. Project-owner SQL remains a high-trust recovery capability: restrict access, record who approved/ran it, and store evidence outside editable profile metadata.

## Roles, screens and actions

| Action | Guest | Member | Moderator | Admin |
|---|---|---|---|---|
| Browse/share Today, Brewing, finalized results, Announcements | Yes | Yes | Yes | Yes |
| Daily YES/NO | If DB permits | Yes | Yes | Yes |
| Submit/upvote Brewing, one per UTC day/device; no self-upvote | Sign-in CTA | Yes | Yes | Yes |
| Read/accept rules; report; block/unblock contributor | Sign-in/support | Yes | Yes | Yes |
| Read private pending submissions | No | Own | Review queue | Review queue |
| Publish/hold pending submissions; reason required | No | No | Yes | Yes |
| Remove Brewing card; reason and audit | No | No | Yes | Yes |
| Review reports; dismiss or hide reported public content | No | No | Yes | Yes |
| Manage Moderator roles by exact verified email/reason | No | No | No | Yes |
| Draft/translate/schedule/publish/withdraw Announcements | No | No | No | Yes |
| View aggregate optional engagement dashboard | No | No | No | Yes |
| Pick tomorrow's winner or reserve its date | No | No | No | No |

Settings reveals Community safety to members, Report queue/Pending review to staff, and Manage Moderators/Admin Announcements/Engagement to Admins. Existing question cards get report/block controls; staff retain Brewing removal. Hiding an already-live/past question is a safety action, not vote editing: original ballots/final snapshots are preserved. A Moderator's content decision can affect candidate eligibility; audits and review must prevent this safety power becoming silent election curation.

## Switch off anonymous daily voting from the DB

In the intended project's **SQL Editor**, after deploying the new functions and installing this app version:

```sql
update private.runtime_controls
set guest_voting_enabled=false,
    guest_voting_message='Sign in with a verified email account to vote.'
where singleton;
select public.get_voting_policy();
```

Set `guest_voting_enabled=true` to restore guest daily votes. Existing ballots/receipts do not change. Brewing already requires sign-in. Current clients poll policy and display the sign-in CTA/message; a stale/offline client cannot override the server policy. Older binaries may show a generic rejection until upgraded, but cannot bypass enforcement. A future minimum-supported-version policy can require that upgrade; this switch does not remotely rewrite old UI.

## Deletion, retention and privacy decisions

There is no universal retention interval called an industry standard. This implementation chooses purpose-limited defaults for owner/legal review:

| Data | Treatment |
|---|---|
| Auth identity, private history/preferences, account read state/rules acceptance, account-device links | Erased with the account |
| Submitted questions and accepted upvotes | Preserve without account attribution; never refund the recognized device's used current-day allowance |
| Selected public question, accepted ballots, final snapshot | Preserve public text/counts; clear author and raw ballot account/device links |
| Current-day device vote block | Opaque installation/question/receipt/time only; expires next 00:00 UTC, purged at daily 00:15 UTC cleanup |
| Other finalized raw ballot-to-device links | Detached after 30 days by daily cleanup; not claimed to be unconditionally anonymous |
| Completed scrubbed deletion jobs / Auth ceremonies | 30 days |
| Brewing removal audit / submission reviews | 180 days; personal references/text scrubbed as implemented |
| Closed reports / moderation and role audit | 90 / 365 days respectively, scheduled daily |
| Announcement audit | 365 days; deleted actor references cleared |
| Optional pseudonymous engagement | Raw events 14 days, session records 30 days; local capability can request erasure on opt-out |
| Expired integrity challenges/budget | Approximately expiry + one day, pruned daily |
| Unreferenced inactive installation registrations | Eligible after 180 days, only when no retained references prevent deletion |

Intervals are thresholds evaluated by scheduled jobs, not exact-second deletion guarantees. Provider logs, email delivery metadata and backups have separate vendor retention: configure/document them before approving policies. Account deletion is not vote cancellation. A security hash is pseudonymous while linkable. Physical identifiers can change; these controls do not prove one natural person across every reset/device.

Keep [legal publication](../legal/README.md), [AI/localization](ai-and-languages.md), [store/website rollout](launch-checklist.md), [analytics/sharing](../insights-analytics-sharing.md), and [test evidence](testing.md) with this implementation.