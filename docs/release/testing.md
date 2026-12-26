# Test coverage and acceptance additions

Run automated checks in CI and again for material changes. Test doubles exercise boundaries; they are not real Google/Supabase Auth/email/native acceptance. SQL regression tests run on disposable databases with synthetic users only.

## Automated layers

1. `npm run test:security`: actual gateway handlers with controlled external boundaries, receipt reconciliation/logout isolation, settings merge conflicts, languages, UTC observer, share intents, charts/consent, integrity verification, Announcements parser/replay/convergence and evidence/runbook guards.
2. `npm run typecheck`, `npm run lint`, dependency/client-config/typecheck-scope/database guards, `npm run verify:operations`. Lint rules are not disabled to obtain success. Edge functions additionally require Deno checking.
3. Apply all migrations on disposable PostgreSQL/Supabase, then run `node scripts/prepare-database-tests.mjs` followed by `npx supabase test db supabase/tests/.generated/*.sql`. Test real permission grants, quota/ownership/session rejection, UTC selection, finalized snapshots, erasure with retained same-day blocks, role revocation/rules/reporting, Announcements revisions/tombstones/read isolation, analytic input bounds and attestation challenge single-use.
4. Website Node tests, Vite build, Wrangler dry-run, fixture Playwright plus axe. Tests verify filtering/PDF/keyboard-layout/UTC/data-outage and draft/legal publication boundaries. Actual vendor credentials and deployments are separate acceptance.
5. Keep **hosted provider/physical-device end-to-end tests** outside unit doubles. Add Maestro or a similar maintained black-box suite for guest browse/vote, OTP+CAPTCHA, Brewing, settings restore, deletion and cross-device lease replacement on signed test builds. Native bot-driving of protected actions must use explicitly separated synthetic test fixtures; do not weaken public CAPTCHA/attestation for CI.

Focus future tests on risks: concurrent writes, response loss, account switch while requests are running, midnight, provider unavailability, malformed data, privilege revocation and accessibility. Avoid tests that merely assert implementation strings when behavior can be exercised.

## What the stress checks do and do not prove

The Announcements model tests process 100,001 immutable changes with duplicate pages and newer edits committed during a pinned pagination cycle, then reconcile to the latest incremental watermark. This tests convergence/idempotence, not requests per second, network bandwidth, hosted DB CPU or mobile frame rate. SQL tests separately exercise the real RPC and permissions. Large hosted traffic needs an approved budget/load profile, observed latency/errors/locks/pool/Google quotas and recovery criteria.

For local race tests use separate database sessions (not a single transaction with sequential calls): race one question/account/device, different accounts sharing a recognized device's daily upvote slot, repeated attestation challenge consumption, two Admins editing a revision, role revocation and deletion. At most one conflicting action may commit; a failed response must not fabricate acceptance. Retain exact outcomes and the disposable environment description.

`python scripts/stress-release-database.py --container pulse-release-YOUR_DISPOSABLE_CONTAINER` exercises five real 16-session races for daily voting, account/device daily upvote allowance, attestation proof consumption optimistic Announcement editing, and the shared new-question/reactivation allowance. It refuses a container without the `pulse-release-` prefix or with existing application users/questions, accepts no hosted connection string, and leaves synthetic data for container disposal. It needs an isolated migrated PostgreSQL database with the test Auth-role bootstrap; it does not start Supabase or verify Google/Auth itself. The script tests transactional contention, not production throughput.

Before scaling, benchmark 1K/100K/1M/100M **scenarios**, not a claim these all fit one Supabase instance. Keep one indexed logical vote table plus immutable per-question result rows. Public past-result reads must not recount every ballot, and no one-table-per-question approach is introduced. See the existing [capacity review](../requirements/capacity-and-storage.md).

## New manual P0 cases, both platforms

- Fresh guest: age/terms info is reachable and readable, explicit declaration is required, no analytics without consent; public browsing, supported locale/font scaling/RTL and sharing work.
- Guest-voting switch: toggle in the test DB while guest and member apps remain open. Current guest UI offers sign-in; stale client/server requests fail. Restoring the switch works without rebuilding and never changes old counts.
- Account lifecycle: new-account-only import consent, existing login replacing local history, remote lease replacement, offline return, manual logout clearing private local state, reauthentication/deletion cancellation, auth deletion failure/retry, lost response, and deletion followed by re-registration/same-day guest vote. Never get a second daily ballot.
- Safety: Member/Moderator/Admin permissions are distinct on screen and server. Report retry is idempotent; own block rejected; another contributor block hides their public text; unblock restores; deletion of a blocked author does not restore selected content. Moderator deletion requires a reason; audits persist with bounded privacy cleanup; revoked staff cannot use an already-open screen. No UI can nominate tomorrow's winner.
- Announcements: all ten translations, future/expired/withdrawn revision, offline cache, bootstrap/incremental duplicate pages, pull-to-refresh/manual refresh, foreground/reconnect, guest-neutral/member-read states, mark read/unread then another-device login, stale detail after edit, rotation/screen-reader/large-text and tap-outside dismissal.
- Charts: no history, some accepted votes, imported history, zero denominators, equal totals, many days, selected submissions and inaccessible/deleted questions; charts expose the same real counts in accessible text. No live interim vote totals.
- Analytics: default off; explicit opt-in, background/idle exclusion, screen navigation and core actions; opt-out erasure/failure/retry; logout/account switch cannot leak the previous account's events. Counts are optional sampled/pseudonymous usage, not exact active-user truth or proof of posting externally.
- Sharing: WhatsApp/Telegram/X intents, copy fallback, Instagram/Facebook system sheet, missing target apps, cancellation, public share image, large/RTL text, restored exact question links and expired/removed target; no private answer/account identity in public content.
- Platform integrity: Play-installed recognized/licensed release succeeds, altered action/cert/version/hash/reused/expired token and provider outage fail. An iOS platform flag cannot exempt a forged Android client. Real iOS App Attest must be implemented and accepted before joint launch.
- Release: signed physical Android and iOS, OTP delivery, long idle/refresh, 00:00 UTC foreground/background transitions, slow/offline networks, low memory, old supported devices, 200% fonts, VoiceOver/TalkBack/reduced motion and all public policy/deletion/support URLs.

Use the detailed existing [app](../test-plans/app.md) and [website](../test-plans/website.md) test plans plus these additions. Record failures and retest the affected behavior; a local pass never automatically approves a store release.

The Supabase pg_prove container mounts selected SQL files without sibling helper files. Always prepare the self-contained suites before the CLI command. The generated directory is ignored by Git and recreated each run; edit the source suites/helpers, not generated copies. Packaging preserves each suite's transaction/TAP plan and never executes the helper as an extra test suite.
