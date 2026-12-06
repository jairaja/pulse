# Owner checklist: both stores and the public website

**Release Android and iOS together.** Internal Android testing can continue first; it is not permission for an Android-only public launch. Verify current provider requirements/fees in the linked enrolment portals: they can change and depend on country, account type and creation date.

## 1. Decide legal ownership and audience

1. Until a company is registered, enrol as the real individual where appropriate and use that person's legal details. Do not invent BetterWorld/BetterWorldApps as an existing entity. Understand which seller/developer details will be public before paying; a later organization transfer has provider-specific requirements and may require new verification.
2. Keep `hi@pulsetoday.app` as attended public support. Resend sends mail; it does not itself provision that inbox. Verify receiving/replying and spam routing.
3. Approve the audience/minimum age and privacy/terms with suitable advice. Initial proposal is 16+ to reduce the complexity of serving young children; age still matters for data protection, store audience ratings and user-generated content even without social profiles. There is no single mandatory industry-standard age. Apply the additional protections that are required for minors/markets actually served.
4. Supply the real operator name and effective date, review `docs/legal/content.json`, and configure app/website legal publication per `docs/legal/README.md`. Keep approval gated until content matches deployed behavior, provider logs/backups and operational deletion practice.

## 2. Google Play developer enrolment

1. Visit [Play Console signup](https://play.google.com/console/signup) using an owner-controlled Google account with strong MFA/recovery. Choose the correct **personal or organization** account and country. Review public contact/address disclosure.
2. Pay the registration fee displayed (historically US$25 one time; verify the current amount/tax), complete identity/contact/payment checks and any required Android-device verification. Keep account/recovery records safely.
3. Create Pulse with the chosen listing language/name and package `com.pulse.worldtoday`. Confirm brand/package ownership before publishing; package identifiers are effectively permanent after distribution.
4. Enable Play App Signing, protect upload credentials, link the Google Cloud project and configure Play Integrity as described in [the Android guide](../android-attestation-rollout.md).
5. Complete app access/reviewer instructions, content rating, target audience/ads declaration, Data Safety, privacy-policy URL and external account-deletion URL. Explain the actual account deletion/retention behavior and optional analytics. Declare only SDK/data use actually present.
6. Build a signed AAB with `npx eas-cli@latest build --platform android --profile production`; upload it to an internal test track. Test with Play-installed physical devices, not a sideloaded preview APK for licensing assurance.
7. Follow the Console's eligibility dashboard for required closed testing/production access. New personal accounts can require a sustained opt-in tester cohort (commonly at least 12 testers for 14 continuous days); use the current rule shown for your account. Internal testing alone may not grant production eligibility.
8. Complete release testing, screenshots, store description/support URLs, then submit for review. Use Managed Publishing where available so approval does not immediately publish while iOS is pending.

## 3. Apple App Store enrolment

1. Visit [Apple Developer enrolment](https://developer.apple.com/programs/enroll/) with an owner-controlled Apple Account, 2FA and accurate legal identity/country. Choose individual while no organization exists; read the seller-name disclosure before enrolment.
2. Pay the annual fee displayed (commonly US$99/year or local equivalent/tax). Organizations need a legal entity and usually D-U-N-S verification; a future organization migration requires Apple's process. Do not wait until launch week to discover verification delays.
3. In Certificates, Identifiers & Profiles register the app's stable bundle ID `com.pulse.worldtoday`, confirm signing/team ownership and capabilities. In App Store Connect create Pulse's app record with that bundle ID and a unique internal SKU.
4. Complete iOS App Attest implementation/provisioning and real-device acceptance before claiming enforced platform integrity. A simulator or Expo Go cannot validate the production App Attest journey. Android verification does not satisfy this gate.
5. Set production EAS variables, then `npx eas-cli@latest build --platform ios --profile production`. Upload using the approved EAS/App Store Connect process. Confirm App Store Connect processing and TestFlight install on physical devices.
6. Complete age rating, App Privacy, encryption/export compliance, privacy/deletion/support URLs, screenshots and reviewer instructions. Include how reviewers obtain OTPs, access gated screens safely and test deletion; do not hard-code a security bypass into public production clients.
7. Run internal/external TestFlight review/testing as required, including Apple accessibility/lifecycle/deletion requirements and user-generated-content reporting/blocking/moderation. Resolve feedback before App Review.
8. Submit with **manual release** selected where available. Wait until both Apple and Google are approved and all release gates pass, then coordinate publication. Processing/propagation differs, so communicate an availability window rather than a guaranteed instant.

## 4. Production Supabase and services

1. Create a separate hosted production project in the intended region. Choose the plan/backups/restore/log retention appropriate to the launch; Free/test is not automatically a production operating plan. Keep test data, SMTP secrets, model credentials and analytics separate. Assess costs from measured traffic rather than claiming a user-count capacity guarantee.
2. Record the production ref in an environment checklist. Configure production Auth OTP email templates/rates, verified Resend sender/DNS, CAPTCHA hosts/secrets, service secrets and stable device pepper. Validate delivery to normal test recipients, expiry and resends before opening enrolment.
3. Back up the empty/current production project as appropriate. Review migration dry-run and apply the complete reviewed chain with explicit linking/project checks. **No development seed or `db reset` in production.** Deploy the functions from [the deployment guide](README.md).
4. Bootstrap the verified owner Admin, configure retention and deletion retry scheduling, check cron health and test support escalation. Set `pulse-production` GitHub environment secrets only after reviewing/monitoring the optional retry workflow. Its schedule is best effort; use a monitored scheduler for stronger operating requirements.
5. Configure independent uptime/health checks, alert destinations, quotas, deletion queue age, moderation queue age and error budgets; run restore/kill-switch/rollover/provider-outage drills per the repaired [incident runbook](../incident-response.md). Git CI passing is not evidence of hosted health.
6. Finish real Android/iOS attestation and enforcement together; do not exempt clients based on a platform string. Default off remains explicitly a test mode. Preserve separate account/device duplicate checks.
7. Test a complete UTC-day cycle with synthetic accounts in **hosted test**, including foreground/background/offline return, winner tie-breaking, no candidate, deletion, report hiding and aggregate immutability. Verify source/translated question semantics and all ten locale layouts.
8. Configure real production mobile public URL/key, independent CAPTCHA/share-link origins, legal identity/support/version, store links and build versions. Do not include service credentials. Build both final native binaries from the exact reviewed commit; review dependency/native permissions and install size.

## 5. Marketing website on Cloudflare

The source stays in `website/` in this repository. Cloudflare serves assets and the public-read Worker; Supabase stores the data. It is independent of mobile authentication and app links.

1. From `website/`, run `npm ci`, `npm test`, `npm run build`, `npx wrangler deploy --dry-run`, then the browser tests from its README. First validate with hosted **test** data.
2. In Cloudflare **Workers & Pages → create/import Git repository**, choose the Workers integration and `jairaja/pulse`. Set root `website`, branch `main`, Node 24, build `npm ci && npm test && npm run build`, deploy `npx wrangler deploy`. Match the Worker name in `website/wrangler.jsonc`.
3. Add runtime `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the intended project. Never use its service-role key. Set attended `CONTACT_EMAIL=hi@pulsetoday.app`; set only real `PLAY_STORE_URL` and `APP_STORE_URL` when listings exist.
4. Add reviewed `LEGAL_OPERATOR_NAME`, `LEGAL_CONTACT_EMAIL`, `LEGAL_EFFECTIVE_DATE`, `LEGAL_APPROVED_VERSION=2026-12-06`, `LEGAL_OPERATOR_COUNTRY=GB`, `LEGAL_MINIMUM_AGE=16`. Until approved, the legal pages intentionally return a draft/unavailable response. Review [the legal guide](../legal/README.md) first.
5. Verify `/api/today`, `/api/brewing`, `/api/results`, `/privacy`, `/terms`, `/delete-account`, `/support` on the Worker test address. Exercise filtering/PDF download/UTC rollover/outage behavior on mobile Safari/Chrome and desktop. The website has no login/vote/submission.
6. In Worker **Settings → Domains & Routes**, attach `pulsetoday.app`/chosen public hostname following Cloudflare DNS instructions; choose and redirect a canonical www/apex host as appropriate. Keep Resend DNS records intact and test mail after DNS changes.
7. When production acceptance passes, change runtime Supabase public URL/key to production, redeploy and recheck. Keep independent CAPTCHA and verified mobile link services on their existing hosts. Do not add the marketing website into auth recovery as an incidental hosting change.
8. Enable monitoring/cache/rate controls appropriate to measured public-read traffic. No routine CAPTCHA is needed for ordinary public read-only browsing; add targeted abuse protection if evidence warrants it. Verify rollback to a previous Cloudflare deployment without touching Supabase/mobile builds.

Full configuration, caching/PDF limitations and browser tests: [website/README.md](../../website/README.md).

## 6. Joint release TODO and approval evidence

- [ ] Finish iOS App Attest and real Play Integrity tests, with no client-platform exemption.
- [ ] Finish static-language/native and public-question translation reviews.
- [ ] Resolve/review the remaining SDK transitive dependency advisories (T26); no forced Expo downgrade/untested major upgrade.
- [ ] Approve real individual legal identity, audience/minimum age, privacy/terms, retention, receiving support inbox and store disclosures.
- [ ] Verify reporting/blocking/moderation coverage, role revocation, translated Announcements and support responses.
- [ ] Verify optional analytics off/consent/withdrawal and correctly describe the limited measurements.
- [ ] Test production backups/restore, secrets, deletion retries/queue alerts, monitored midnight rollover and incident drills.
- [ ] Pass full hosted/physical-device app and website acceptance; record provider, build, commit, device, reviewer and date.
- [ ] Complete Google enrolment/required testing and Apple enrolment/TestFlight; obtain both store approvals.
- [ ] Complete listings/links/policies/website and review signed final Android and iOS builds together.
- [ ] Copy `evidence.example.json` into a release-specific evidence record. Set its exact commit/builds and real reviewed evidence for every gate, then run `npm run verify:release` with `RELEASE_EVIDENCE_PATH` and reviewed public legal variables. Never mark missing checks passed to make the script green.
- [ ] Owner explicitly approves the joint launch. Publish both platforms in the agreed window; verify download/install/login/vote/deletion/links on public builds, then monitor/support closely. If one platform is blocked before launch, hold the other.

The verifier checks evidence structure and missing translations; it cannot observe store approval or prove a provider verdict. Maintain rollout/rollback evidence independently and revalidate after material changes.
