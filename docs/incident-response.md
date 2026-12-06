# Incident response and operational drills

This is the canonical runbook. It replaces the accidentally merged competing versions. A document or passing static check is not evidence that paging, recovery or a drill worked. Assign named people and keep evidence in the private operations roster before production launch.

## Ownership and severity

Assign a primary incident commander and backup. Set `OPS_ALERT_ASSIGNEE` and enable notification delivery. Critical incidents include credible vote manipulation, exposed server credentials, widespread authentication/verification failure, unavailable finalization, and unexplained accepted-vote anomalies. Acknowledge critical alerts within the roster's agreed target; escalate to the backup if unacknowledged. GitHub scheduled Actions can be delayed or disabled, so they do not establish a paging SLA. Configure independent uptime/dead-man delivery before public release.

## First 15 minutes

1. Record UTC start, severity, commander, affected services, deployment/configuration versions and next update time. Acknowledge the alert.
2. Distinguish integrity risk from unavailability. Preserve aggregate counters, sanitized request IDs and a timeline. Do not paste credentials, CAPTCHA/attestation tokens, emails, device identifiers or individual ballots into public issues.
3. If accepted votes may be wrong, use the authorized production SQL session to commit the Kill switch:

   ```sql
   update private.runtime_controls
   set voting_enabled = false, updated_at = now()
   where singleton
   returning voting_enabled, updated_at;
   ```

4. Verify an otherwise valid authorized canary write is rejected while public reads remain available. During floods, also use the approved gateway/rate controls; disabling a database write is not an ingress rate limiter. Never disable CAPTCHA or attestation to make verification-outage monitoring green.
5. Escalate to the backup/provider and privacy owner as applicable. Publish only verified impact and the next update time.

## Recovery procedures

- **CAPTCHA outage:** check the actual HTTPS verification page, exact widget hostname, action, public site key, server secret and binding. A consumed token requires a fresh challenge. Test cancel/retry and accessible failure messaging on a real device; no silent bypass.
- **Attestation outage:** inspect safe verifier outcome categories, policy mode, expected package/cert/version, provider credentials and service availability. A missing/unverifiable verdict must not be labelled genuine. Use the approved rollout policy; changes require an incident decision and audit, not ad-hoc client bypasses.
- **Secret compromise:** contain affected writes, rotate provider secrets with overlap where supported, redeploy and verify before revoking old credentials. Follow Supabase's current key/session revocation procedures for privileged-key exposure. Rotating `DEVICE_FINGERPRINT_PEPPER` changes recognized-device identity and requires a reviewed migration/reconciliation plan. Record key version IDs only, never values.
- **Authentication failure / SESSION_REPLACED:** establish app/backend version alignment and OTP → CAPTCHA → Pulse lease activation. Guest reads succeeding do not mean authenticated authorization is healthy. Follow [session troubleshooting](troubleshooting/session-replaced.md); do not disable the lease guard or manually bless a session to suppress the error.
- **Finalizer replay:** inspect `cron.job` and `cron.job_run_details` privately. The correct schedule is `0 0 * * *`. An authorized operator can run `select * from private.finalize_daily_pulse(now());` and replay once to confirm zero further changes. No direct edits to finalized snapshots. Check the eligible published community queue; no administrator-scheduled replacement winner.
- **Moderation / Announcements:** stop unsafe publication through the authorized controls, preserve private review/audit evidence and remove inappropriate live content through its supported flow. Check worker versions, translation versions and role assignments before restoring publication. Public caches/downloaded images cannot necessarily be recalled.
- **Deletion failure:** preserve the durable deletion job and retry through the approved worker. Do not recreate a deleted account or remove retained same-day anti-abuse state to clear an error. Do not report success until the supported deletion state completes.
- **Rollback:** redeploy the last verified compatible Edge Function/configuration and prepare a corrected mobile build when needed. Do not blindly reverse migrations or restore an old database over accepted votes. Rehearse an isolated restore with an approved recovery point and accepted-vote reconciliation first.

Re-enable voting only when the commander and a second authorized reviewer record the cause, containment, receipt/result integrity, verification checks, scheduler state and alert delivery. Use the same SQL with `voting_enabled = true`. A green monitor alone does not authorize recovery. Record any correction to materially affected published results through the approved audit process.

## Exercises and evidence

The actual transactional drill command is:

```sh
node scripts/drill-operations.mjs
```

Set `OPS_ENVIRONMENT=staging`, `OPS_STAGING_DATABASE_URL` and `OPS_STAGING_DB_HOST` through approved secret management. The runner requires the independently approved host, sets short timeouts, tests database kill-switch rejection/finalizer replay, and rolls back. It writes `ops-drill-evidence.json`. This is **not** proof of committed gateway shutdown, provider-secret rotation, notification delivery or deployment rollback. A label/host guard reduces mistakes; it does not cryptographically establish staging.

Before public launch, after material security changes, and at the roster's scheduled exercise interval:

| Exercise | Required evidence |
| --- | --- |
| Alert delivery | Intentional staging failure; primary/backup acknowledgement and recovery timestamps; dead-man absence detection |
| Kill switch | Committed staging switch rejects gateway writes; public reads continue; authorized recovery |
| Secret compromise | Version IDs, failed old credential, successful replacement, pending-token expiry, documented pepper strategy |
| CAPTCHA outage | Fail-closed requests; cancel/retry and VoiceOver/TalkBack failure handling on physical devices |
| Finalizer replay | Delayed/duplicate/concurrent execution, zero-vote/tie cases, unchanged finalized snapshots, hosted midnight evidence |
| Rollback | Before/after SHA, compatibility checks, isolated backup restore time and accepted-vote reconciliation |
| Account deletion | Durable retry, account removal/privacy evidence, unchanged aggregate results, retained same-day duplicate block |

Each exercise records environment, participants, UTC times, target/observed recovery, sanitized evidence, failures and remediation owner/due date. Run staging exercises before a production game day. After an incident, keep corrective work open until verified. Store detailed security evidence privately and publish only approved sanitized material.
