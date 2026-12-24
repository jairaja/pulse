# Initial-release validation record — 6 December 2026

Repository branch: `feat/initial-release-completion`, based on main `477b063`. This records the implementation checks, not store readiness. No hosted Supabase migration, live provider credential, Cloudflare publication or store submission was performed.

| Check | Observed result |
|---|---|
| Application Node suite | 57 tests pass, including SQL packaging regression checks |
| TypeScript and Expo lint | Pass; hook/purity rules retained |
| Expo SDK dependency alignment | Pass on SDK 57 patch versions |
| Expo Doctor | 21/21 pass; valid splash config-plugin replaces removed root splash field |
| Expo Android/iOS export | Both production JavaScript bundles export successfully, including lazy native module boundaries; not signed native builds |
| Deno function checks | All ten Edge entrypoints pass |
| Client config, TS scope, migration allowlist, source-conflict/runbook guards | Pass |
| Migration chain | All 20 migrations apply to a freshly initialized isolated PostgreSQL 16.15 container |
| SQL regression | 400 pgTAP assertions pass across 17 suites |
| Independent-session races | Four races with 16 concurrent sessions each: exactly one daily vote, one daily account/device upvote, one integrity-challenge consumption, one Announcement revision update; other attempts duplicate/replay/stale rejected |
| Announcements model | 100,001 changes converge with duplicate pages and updates during pinned pagination; not a hosted load test |
| Website Node/build | 20 tests pass; Vite production build passes |
| Website deployment dry-run | Wrangler bundle/assets validation passes; no deployment |
| Website browser suite | Pass on system Chromium: responsive/filter/pagination/settings/search/hidden-content/PDF/outage checks and axe checks on covered views |
| Static-message inventory | Exact English fallback inventory tracked; **195 new keys per other locale await translation/native review** |
| Public-release verifier | Intentionally fails while new translations and human/provider evidence are pending |
| Dependency audit | After compatible `npm audit fix --ignore-scripts`: **6 remaining entries, 3 high/3 moderate, no critical**; tracked T26, release security review pending |

## Environment and practical limits

Node 24.19, Expo SDK 57, Linux. The database tests used a disposable PostgreSQL container with pgTAP/pg_cron and **test-only Auth roles/users/session-claim functions**, not a running hosted Supabase/GoTrue/PostgREST/Realtime stack. They execute real migrations, triggers, grants, constraints and RPCs. The CI database job is separately configured to run a full local Supabase stack with development seeding disabled. Hosted JWT/Auth/session-replacement behavior, SMTP, network/RLS integration, Realtime delivery and provider failover still need acceptance on the selected test project.

The real concurrent-session script is `scripts/stress-release-database.py`; its tests leave synthetic rows in a deliberately empty disposable container. No production credentials or hosted endpoints are accepted. Neither those races nor the in-memory change-feed test measure a production concurrency limit, Google quota tolerance or mobile rendering performance.

Mocked Google transport/verdict tests validate signatures, payload binding, package/certificate/version/license/time checks, replay prevention and provider-failure quota behavior. They do not prove a genuine Play-distributed device verdict. iOS App Attest remains unimplemented. Both signed physical-device paths must pass before the joint release.

## Remaining dependency advisories (T26)

The audited SDK paths are `expo-router → query-string → decode-uri-component` (malformed URL-decoding denial of service) and `expo → @expo/fingerprint → minimatch` (glob handling). Six reported entries include dependent packages; they are not six independent flaws. Compatible audit updates removed the previously reported critical Windows spawn and other patchable entries. The audit command remains nonzero for the remaining paths.

The suggested `npm audit fix --force` proposes a breaking Expo downgrade/SDK switch. It was not applied. Blindly replacing the old CommonJS decoder with a new ESM-only major/minor API can also break routing. Resolve with a maintained upstream version or a specifically reviewed compatible change, then exercise malformed/large links, normal deep links, Metro/native builds and both platforms. Record the security review in the required release evidence; this is not waived by passing the ordinary tests.

## Pending owner/provider evidence

Use [the launch checklist](launch-checklist.md) and `evidence.example.json`. Pending: real individual operator name/policy approval and age/audience review; support inbox and no-app deletion process; hosted deletion/retention/backup/rollover/monitoring drills; moderation service dispatch and multilingual policy evaluation; new static/content translation review; real Play verification and iOS App Attest implementation; signed physical-device testing; store enrolment/approval and coordinated public publication. Code + email sign-in links remain deferred in T22.

## SQL runner packaging correction

The initial GitHub database run exposed that Supabase CLI mounts selected SQL suites without their sibling helper directory. Eight suites could not resolve `\ir ../helpers/session-fixtures.sql` and exited before assertions. The workflow now expands relative includes into 17 self-contained generated suites before calling the same Supabase pg_prove runner. Regression tests reject missing, escaping and cyclic includes, remove stale output and compare expanded source. All 400 SQL assertions also pass from a directory containing only those generated suites in isolated PostgreSQL. This packaging validation does not replace the full Supabase GitHub job.

## Community/settings/automatic moderation follow-up

Local follow-up checks: 60 Node tests pass; TypeScript, lint, migration/config guards and Deno checking pass. All 22 migrations apply to a fresh isolated PostgreSQL test database. The 18 SQL suites pass with 418 assertions, including contribution retention, preserved viewer blocks, revision/lease ownership, unattended publication, provider retry/backoff and retry exhaustion. As above, the disposable database uses test Auth stubs; full Supabase CI and real provider/device acceptance are separate. Compact controls still require narrow-device/large-text/screen-reader acceptance. New release copy now has 196 missing keys per non-English catalog; hiding two locales does not resolve that review gate.

## Announcement/reactivation follow-up

Local checks: 61 Node tests pass, TypeScript/lint/Deno checks pass. All 24 migrations apply in fresh isolated PostgreSQL with the test Auth bootstrap; 432 SQL assertions pass across 19 suites. The extended stress script passes five separate 16-session races. Its mixed new-question/reactivation race accepts exactly one request and rejects the other 15 through the shared daily allowance. Tests also cover target-bound human verification, retained support/timestamps, replay, ownership, policy-hidden/audited removals, allowance display and hard-cleanup non-refund. Eight-language Announcement publication and older hidden-locale fallback are verified. No hosted deployment/provider inference/push delivery or signed-device acceptance was performed. Downvotes/undo remain proposals.
