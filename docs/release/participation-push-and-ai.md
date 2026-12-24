# Participation, eight-language Announcements, push and AI setup

This records the owner's next decisions and the implementation following PR #275. The **16+ age policy stays**. Downvotes/undo remain proposals, not implemented voting behavior. Apply forward migrations 009/010, deploy updated `community-action`, and install the updated app after reviewing this PR. No hosted deployment is implied.

## Reports and downvotes

Keep **Report**. It communicates a possible safety/policy breach with a reason; a downvote communicates preference. A controversial question can be safe and worth asking. Low popularity must not automatically label it abusive. Reports must not consume the participation quota, change ranking or hide content automatically just because many accounts reported it. Keep rate limits, account checks, private review/audit and appeals. Reporting/blocking is also relevant to mobile-store user-generated-content expectations.

For initial release prefer upvotes + Report and postpone downvotes. Negative voting enables coordinated suppression, retaliatory voting and majority suppression of minority topics. Account/device limits and CAPTCHA/attestation raise the cost but cannot eliminate coordination across legitimate people/devices.

If downvotes are approved later, prefer one **daily reaction allowance** (either up OR down), with one active direction per question/account and a device/day constraint. The owner's proposed separate disabled-upvote/disabled-downvote buttons would instead allow two actions/day: one positive and one negative on different questions. That distinction needs an explicit product decision. Disallow self-support and keep direction/date constraints authoritative in the database; UI disabling is only feedback. Do not select a net-score formula until modelling brigades, new questions, ties, exposure and language/community imbalance. Keep separate exact counts internally even if the UI emphasizes support.

Upvote undo is technically possible before 00:00 UTC, but it must move a single reserved daily allocation atomically, not delete its security allowance and issue a reusable refund. A reasonable future design is change support before the cutoff, with a small change cap (for example three/day), same account/device, no self-support, no hidden/selected targets, server timestamps, request idempotency and a transaction coordinated with the midnight finalizer. Changes committed after cutoff cannot alter that day's winner. No account/logout/reset should refund another allowance. For the first release retain the existing confirmation/final submission behavior; do not add undo casually alongside downvotes.

## My Pulse and reactivation — implemented

Members use **My Pulse → Asked** to see their submitted text, original timestamp and state: pending review, in Brewing, selected, results available, archived or removed. The results-available display is based on an actually finalized daily result. Private removed/archived content does not become public merely because its owner can see history.

The new Reactivate action appears on the owner's archived question. It confirms that it uses today's question allowance, performs the existing human/device checks, and is accepted only by the service gateway. The same DB allowance covers **a new submission OR a reactivation per account per UTC day**. Two concurrent requests cannot reserve two slots. Same-request retries do not spend another slot; fresh attempts after acceptance do not provide another allowance.

Reactivation retains the ID/text, existing upvotes, original timestamp, author and related records. It returns the existing previously published candidate to Brewing with a fresh publication/eligibility timestamp. Original timestamps remain the tie-break basis, so reactivation does not manufacture a later-submission advantage. It cannot become eligible retroactively at a missed midnight cutoff. An active duplicate blocks reactivation.

Hidden/policy-removed questions (including the persistent removal flag after detailed audit expiry), candidates with a removal/hide audit, never-approved drafts, other people's questions and already-selected daily questions cannot be reactivated. Here “moderated questions cannot be reactivated” means **removed for policy**, not every ordinary question that successfully passed safety review. No text edits are bundled with reactivation; editing content requires safety review and must not silently inherit support for different wording.

Automatic ageing thresholds remain an unapproved proposal from the earlier guide. This PR does not start a bottom-N purge or automatically age out all current candidates. The archived state/reactivation path is ready for a later reviewed archival job. In a hosted test project an authorized operator can archive a synthetic previously published unselected candidate to exercise the path. Existing accepted community contributions are retained independently of account deletion.

## Announcement languages — implemented

Admin authoring and publication now use the same eight visible locales as Settings: English, Mandarin simplified, Hindi, Spanish, Modern Standard Arabic, French, Portuguese and Russian. New publication requires these eight, not Bengali/Urdu. Hidden translations already stored are preserved; old hidden-locale clients can receive the existing fallback. No locale-data deletion or DB visibility switch is introduced. A future re-enable needs a coordinated UI/publishing-contract migration and review, not just claiming untranslated fields are complete.

## Phone-tray push: owner setup, step by step

Push delivery remains a separate implementation task. Source exists for in-app Announcements; there is currently no production push token registration, campaign outbox or receipt worker. Setting credentials alone cannot enable phone notifications. Recommend Expo Notifications + Expo Push Service initially, backed by APNs/FCM, with server-side token management and delivery receipts.

1. Confirm owner access to the current EAS project and its Android package/iOS bundle ID `com.pulse.worldtoday`. Keep test and production credentials/configuration separated. Decide initial notification types: optional daily-question alerts and explicitly selected Admin Announcements; do not automatically push every edit.
2. Create/select a Firebase project for Android testing in Firebase Console. Register the Android app using the exact package name. Download `google-services.json`; configure the app's Android Google services file through the reviewed Expo/EAS setup. This client configuration file is different from a service-account private key.
3. Enable/configure Firebase Cloud Messaging HTTP v1 as required by the current Console. In Google Cloud Console select that Firebase project, open IAM & Admin → Service Accounts, and create a dedicated sending account using the permissions specified in the current [Expo FCM v1 setup guide](https://docs.expo.dev/push-notifications/fcm-credentials/), rather than granting project Owner. Protect its JSON private key. In `npx eas-cli@latest credentials --platform android`, upload/configure the FCM v1 credential through the supported EAS flow. Do not reuse the Play Integrity credential indiscriminately or commit either server key.
4. For iOS, enrol in the paid Apple Developer Program when ready for distribution/push capabilities. Confirm the app identifier/team and enable Push Notifications. In Apple Developer → Certificates, Identifiers & Profiles → Keys, create/authorize an APNs authentication key (or let the EAS credential flow guide its creation), keeping Key ID/Team ID and the private `.p8` safe. Configure it through `npx eas-cli@latest credentials --platform ios`; protect Apple/EAS access and record recovery ownership.
5. Allow implementation of `expo-notifications` and its config plugin, Android notification channel, token registration using the EAS project ID, and real foreground/background/tap handlers. Build fresh signed Android/iOS test binaries. Use physical phones for acceptance; Expo Go/simulator behavior is not proof of production APNs/FCM delivery.
6. Decide opt-in wording and preferences. Ask permission only after a contextual “Notify me” action; declining must not block app participation. Daily alerts, Announcements and quiet hours should be configurable. Consent belongs to this device; signing into another device must not grant OS permission there. Keep guest payloads public/neutral and never include private vote choices or account history on a lock screen.
7. Implement protected token registration/rotation/unregistration, correct account/logout/deletion handling, minimal retention and invalid-token cleanup. An OS token is an address, not authorization. Never put service credentials in `EXPO_PUBLIC_` variables or log tokens.
8. Implement a durable campaign/outbox with bounded batches, idempotent question/day/installation delivery keys, rate limits, retry/backoff and receipt processing. Handle invalid/unregistered tokens without endlessly retrying. Keep in-app read status independent: delivery/opening a push is not explicit “mark as read.”
9. Daily-question campaigns run after successful 00:00 UTC rollover; the notification cannot create/select a winner. Respect local quiet hours and daylight-saving changes. Delivery timing is best effort under OS/network restrictions, not guaranteed at exactly midnight. Tapping must re-resolve current public data and handle expired/removed questions or an already-voted state.
10. Test Android/iOS permission grant/deny/revoke, foreground/background/terminated app, offline phone, tap/deep link, reinstall/token rotation, logout/other-device login, deleted accounts, duplicate campaigns, expired content, localization and provider outages. Verify actual delivery receipts in an isolated test environment before production.

Owner deliverables: EAS/Firebase/Apple account access, securely configured APNs/FCM credentials, chosen notification types/quiet-hour policy, and physical-device testers. Keys should be configured in provider/EAS secret storage, not pasted into chat. Exact Console prompts can change; use the current EAS credential flow.

## Completing static strings without native reviewers

Use a documented machine-assisted review rather than leaving strings untranslated or claiming native review occurred. Quality assurance is still needed, particularly for OTP, deletion, privacy, quotas, safety and UTC wording.

1. Freeze the English source and a short Pulse glossary (Brewing, Ask, upvote/support, Report, UTC, account deletion). Identify the eight visible locales; retain hidden catalogs separately.
2. Batch missing keys through a translation-capable API with a locale/style glossary and strict JSON output. Preserve keys, `{placeholders}`, URLs, brand names, UTC semantics and yes/no polarity. Do not send private user data. Use server-only credentials and a small generation budget.
3. Have an independent model/provider critique the translations against the English source. Back-translate critical text separately and ask specifically about negation, irreversible deletion, daily allowances and identity/session replacement. Two models can share errors; agreement is evidence, not proof of fluency.
4. Resolve disagreements in bounded rounds and track uncertain keys. Use automatic key/placeholder checks, Unicode/RTL checks, untranslated-string detection and plural/number/date examples. Do not merely copy English into every catalog to clear tests.
5. Inspect real screen captures on narrow/wide devices at large text, especially Arabic RTL, mixed-direction email/OTP, Chinese wrapping and Hindi shaping. Test accessibility labels and destructive confirmation actions. Link text-only errors back to their originating screen for context.
6. Record the exact model/prompt/source version, checks and owner approval as **AI-assisted, not native-reviewed** evidence. If critical semantics remain uncertain, hold that locale/flow rather than treating a back translation as legal/safety approval. Publish a working feedback/report-a-translation path and use a small opt-in beta.
7. If any budget becomes available, prioritize paid spot review of destructive/safety/legal copy before marketing copy. Legal-document review remains a separate task. User feedback is valuable but should not be the first check on an irreversible action.

The actual generated static translations are not supplied by merely documenting this process. `pending-release.json` remains the truthful inventory; complete active catalogs and their evidence before approving public release.

## AI translation of questions: remaining implementation and owner inputs

Choose a translation-capable model/provider, approve cost/retention/region and configure its server key in hosted test secret storage. Supply/approve a small glossary and test questions including negation, dates, idioms, mixed scripts and controversial topics. Do not infer a question's source language merely from the user's selected app language.

Implement a durable queue after content approval, keyed by question/source-version/target-locale/policy-version. Preserve original wording and all votes. Generate the other visible locales with strict structured output; validate lengths, placeholders, polarity and source fidelity, then store provider/model/policy/source-hash/review metadata. Outages leave an explicit original-language fallback; they must not invent completion. Edits invalidate translations and require safe review rather than changing meaning during a live ballot. The current schema/read fallback is not an operational translation pipeline.

Use independent automated critique/back-translation, seeded negation checks, owner inspection of back translations and beta feedback when native reviewers are unavailable. Publish only a version whose safeguards pass. Translation must not add new facts, change a yes/no question's scope or become a new moderated source. Test retry/duplicate jobs, source edits mid-generation, stale results, RTL cards/shares/PDFs and midnight. Generative translation may be chargeable even if the dedicated moderation endpoint is free under the provider's current policy.

## Moderation: what the owner needs to do

Follow the OpenAI setup in `follow-up-answers.md`: dedicated API project/key, budgets/alerts (which may be soft limits), current model rate limits, data-control review, and hosted `OPENAI_API_KEY`/`MODERATION_WORKER_SECRET`. Deploy the migrations/functions and manually test the private retry worker before enabling its production schedule. Set a named owner for uncertain reports/appeals and monitor queue age/outages.

Approve written examples of allowed/disallowed content, including personal information, threats/hate/exploitation/spam, targeted individuals and ambiguous but legitimate questions. Start with English-labelled examples and independently checked translations into the visible languages, plus benign sensitive topics, obfuscation and mixed scripts. Owner decisions about English policy labels are still required. Machine-translated evaluation sets cannot establish native-language accuracy by themselves. Review false accept/reject differences by language and retain a conservative pending/human route for disagreements. No human team's 24/7 availability is assumed, and provider failure never publishes unchecked content.

## GPT-6 Luna and alternative providers

Do not treat an agent-selector label as confirmation of an API model ID, endpoint support, availability, rate limit or price. No live API catalog/benchmark was verified for “GPT-6 Luna” here, so there is no evidence to call it the best moderation model. A general-purpose model cannot simply replace the model name at `/v1/moderations`; use the provider's supported endpoint/structured-output contract.

Keep the dedicated `omni-moderation-latest` path as the existing safety foundation, subject to its measured quality and current terms. A small general-purpose model can add Pulse-specific checks or translate content through a separate evaluated endpoint. Consider Azure AI Content Safety for a dedicated moderation comparison, and Google's Gemini Flash / Anthropic's Haiku families for translation/custom classification. Verify current models, coverage, regions, retention and prices before choosing. None is automatically better across all eight languages.

Compare the same labelled/adversarial corpus, false negatives on severe harms, false positives on legitimate questions, negation/PII/custom-rule coverage, per-language behavior, latency, retry reliability, payload schema and total cost. Do not adopt autonomous agents for this bounded classification task or send all user text to several providers without privacy/budget review. The initial implementation remains OpenAI-backed; no provider switch or paid inference was performed in this change.

## Acceptance/deployment

- Apply migrations 009/010 after 008, deploy updated `community-action`, then test the new client. Old clients cannot bypass the daily quota by creating a new submission after reactivation.
- Confirm eight-language Announcement publication, existing hidden translations, old-client fallback and stale Admin revisions.
- Confirm own ordinary archived question reactivates once; another new submission/reactivation that day is rejected; support/timestamps remain; policy-removed and other-author questions are rejected; stale responses and concurrent requests cannot spend two slots; midnight eligibility remains server-owned.
- Keep 16+ unchanged. Native/signing/provider acceptance, translations, iOS App Attest and joint Android/iOS public launch gates still apply.
