# Initial-release insights, optional analytics and social sharing

6 December 2026. Prepared repository implementation; deployment and physical share/provider acceptance remain separate.

## My Pulse charts

Signed-in members have a private 7/30/90-day range with YES/NO answer distribution, actual UTC activity (answers/upvotes/questions), selected counts and up to ten finalized comparisons between their own answer and participating Pulse voters. No interim daily counts are used. The existing majority-alignment denominator still excludes ties/live questions; all charts have count text and a daily table alternative. Ranges are bounded and account session authorization is checked in SQL. Guest local history remains guest local history; charts do not invent account or population-level insights.

## Engagement analytics and consent

`AnalyticsProvider` wraps the app inside preferences/theme; `AnalyticsPreferences` is embedded in Settings. Collection starts **off** and only follows an explicit local opt-in to the versioned consent text. Refusing has no effect on voting, account access or browsing. Logout/account deletion's local reset clears consent, pending events and random session capability; the mounted provider observes the local generation and stops/attempts capability erasure.

Allowed measurements are screen categories, bounded interaction event names, a social channel enum and foreground-active intervals. A screen category is a fixed enum, not a raw route or query. Foreground active time uses monotonic elapsed time and stops counting after 60 seconds without touch/navigation; it is an estimate, not a stopwatch of attention. Background time is excluded. No email/account/device/question IDs, raw answers, question text, draft contents or arbitrary event JSON properties are accepted.

Events are **pseudonymous**, grouped under a random, unlinked 24-hour capability. They are not evidence of a unique person. Session capabilities are hashed server-side and cannot be enumerated by clients. Current retention is raw events/deduplication rows up to 14 days and non-account-linked capability rows up to 30 days; a daily cron prunes them. There is no indefinite third-party tracker or longer-lived aggregate warehouse. Turning off collection erases the current session via its capability when reachable; offline erasure may fail, in which case the UI states the retention bound. Deleting an account cannot identify older unlinked sessions whose local capability is already gone; the retention limit handles those. Do not promise retroactive individual erasure of data with no retained identity mapping.

Collection uses the new `engagement` Edge Function and service-only SQL RPCs. It enforces exact event keys, allowed event/screen/channel values, batches up to 20, payload up to 8192 bytes, individual active intervals up to 60 seconds, at most 500 events per session, idempotent batch IDs and a global new-session-per-minute budget. These are cost bounds, not proof that events came from humans. Transport failures never block ordinary Pulse actions. Configure Cloudflare/provider abuse controls for observed traffic if needed.

Admin-only **Engagement overview** reports aggregate event counts and active minutes for the last 7/14 days; Moderators/members cannot read it. Metrics exclude users who do not consent and therefore must not be labelled total app audience, representative engagement or retention of all people. No real provider credentials or production data were enabled by adding this source.

Deploy migration `202612060004_insights_and_analytics.sql`, deploy `engagement` with in-function bounded validation and `verify_jwt=false`, then rebuild the client. The API uses its own random capability, not the app account cookie/JWT, and does not expose private session records. To stop ingestion operationally:

```sql
update private.engagement_controls set enabled=false where singleton;
```

Keep the consent and deletion-retention wording in the approved Privacy Policy consistent with this implementation before launch. The initial local opt-in is deliberately not inherited from a logged-in account on a new device.

## Social-specific sharing

Use `SocialShareButtons` with public `kind/id/text`; never pass a private answer or nickname as automatic attribution. The compact action opens optional destinations. WhatsApp/Telegram/X use explicit user-triggered public text/link intents. Instagram/Facebook use the operating system sharing sheet, with public link copied for destinations that drop captions; no authenticated social API, silent posting or fabricated post-completion claim exists. A new installed app may not be present in the OS sheet; users can use Copy link instead.

Physical acceptance must cover Android/iOS native share, cancelled sheet, unavailable target, URL encoding, private-data exclusion and installed/uninstalled public link behavior. Opening an intent is not evidence of a published post. Link association/signing configuration remains necessary and independent of the marketing website.

## Tests

Node tests in `tests/engagement-sharing-insights.test.mjs` cover privacy-safe channel intents, cancellation, opt-in sink, active/background/idle calculations and chart totals. `supabase/tests/database/engagement_insights_test.sql` covers permissions, consent version, event validation, deduplication/conflicts, quotas, erasure, admin visibility and private insights. A real hosted receipt/cron/privacy/browser/device acceptance pass remains required; these files are not a claim of hosted load or signed-device testing.
