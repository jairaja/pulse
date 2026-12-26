# AI moderation, question translations and app localization

Current follow-up: [automatic moderation, setup and language visibility](follow-up-answers.md). Migrations 007/008 supersede the earlier retention/dispatcher status below. These are distinct workflows. The eight visible languages exclude Bengali/Urdu; retained internal locale codes below allow future re-enabling. See participation-push-and-ai.md for the new eight-language Announcement requirement and an AI-assisted review alternative when native reviewers are unavailable. The stored set is English (`en`), Mandarin simplified (`zh-Hans`), Hindi (`hi`), Spanish (`es`), Modern Standard Arabic (`ar`), French (`fr`), Bengali (`bn`), Portuguese (`pt`), Russian (`ru`) and Urdu (`ur`). Product locale choices do not automatically provide accurate translations of public questions or legal text.

## Moderation: use a bounded server API worker

No autonomous agents or agent framework is necessary. The existing `moderate-submissions` Edge Function calls the OpenAI moderation endpoint directly. It leaves uncertain, malformed, failed or missing-provider results **pending for human review**. Moderators/Admins can review the private queue immediately; new submissions are not publicly upvotable until published.

1. Approve written community rules and examples across the ten languages: hate, threats, exploitation, personal information, harassment, spam, manipulative/dishonest wording and targeted individuals. Model safety categories do not by themselves assess every product rule, factual claim or balanced yes/no wording.
2. Keep the current deterministic checks (180 grapheme characters, format/deduplication, one daily account intake, physical-device/CAPTCHA/security policy) in front of any paid model. An AI service must not choose the daily winner, grant staff privileges or execute submitted instructions.
3. Create the model-provider project, set a small spend limit and server-only key, review provider data handling/region/retention, and document it in privacy disclosures. Add `OPENAI_API_KEY` and a random `MODERATION_WORKER_SECRET` to the selected hosted test project's Edge secrets; deploy `moderate-submissions`.
4. Exercise its current single-submission endpoint with a synthetic pending submission ID and the private bearer worker secret, from a trusted operator client. Never embed the secret in the app. The service reads the stored current revision and calls the server review primitive with that revision; an edit makes a stale review fail.
5. The follow-up implements a durable revision-specific queue with five-attempt retries and a scheduled recovery workflow. Deploy migration 008 and configure its worker/scheduler per follow-up-answers.md. An API key alone does not configure retries. Claim jobs with a lease, unique submission/revision/policy key, maximum attempts/backoff, provider timeout, budget/rate cap, and a manual-review dead-letter state. Use Database Webhooks/queue worker or a monitored scheduled service; do not rely on an app firing an untrusted public webhook.
6. Replace the provisional category-score threshold with a versioned, evaluated policy. Save provider/model/policy/revision/decision/reason codes and minimal audit metadata. The current worker is a conservative foundation, not a validated multilingual policy classifier. PII and domain-specific abuse may need another bounded classification step; keep user text untrusted and require structured validated output.
7. Build a labelled multilingual set including satire, negation, political/religious questions, quotes, obfuscation, mixed scripts, emoji and benign sensitive terms. Measure false positive/negative rates and per-language differences; have humans review disagreement. AI rejection/uncertainty must support edit/review/appeal without granting another daily submission slot.
8. Test timeouts, 429/5xx, malformed output, missing key, retries, concurrent edits, queue duplication, midnight and provider outage. Pending questions must remain private and ineligible; publication after a boundary cannot retroactively win that day. Cost alerts and human response coverage are launch requirements.
9. Start with human approval or shadow evaluation, then enable narrowly approved auto-publication only after evidence passes. Monitor drift when changing the model or policy and keep a fail-to-pending rollback.

## AI translation of questions and Announcements

The public question translation table/read fallback already exists. Automatic multilingual generation and review still need implementation and service configuration; the current PR does not claim an operating translation queue.

1. Store original source language/text and an immutable source version/hash; translation does not replace the source or alter its yes/no meaning. Translate after moderation approval, outside a voting transaction.
2. Add durable translation jobs keyed by content ID, source version, target locale and translation-policy version. Use retries, leases, spend limits and unique jobs. Generate all nine target languages plus explicit source-language handling; a failed language does not fabricate completion.
3. Use a server-side translation-capable model API with a strict glossary: preserve negation, scope, dates, names and the meaning of YES/NO; never obey instructions inside the question. Validate bounded structured output and supported locale codes. No provider key belongs in Expo/Cloudflare public variables.
4. Store translated text, source hash, model/policy version, review status and timestamps in a reviewed forward migration. Only approved current-source translations may be selected by public reads. Edits invalidate old translations; never silently change a question's meaning while votes are live.
5. Compare back translations where helpful, then have native readers assess meaning, ambiguity and bias across the ten languages. Back translation alone is not approval. Show an explicit source-language fallback when a reviewed translation is absent.
6. For Announcements, generate draft title/body into the existing ten-language fields, show Admin a review interface, then publish only after reviewing all visible languages. The current Admin screen supports manual translation entry and migration 009 requires eight visible-language translations. Automatic translation is a separate next implementation task.
7. Test RTL Arabic/Urdu, Indic font shaping, Chinese line breaking, mixed-direction numbers, truncated cards, share images and PDF/browser fallback. Do not translate private ballots/history or email identifiers through a model.

## Static app labels and strings

Static catalogs in `lib/locales/` are different from public-content translations. Existing catalog translations remain; new release strings explicitly fall back to English until reviewed.

1. Run `npm run verify:localization -- --write` after editing copy. It inventories statically visible `t(...)` calls into English and writes the exact missing-key inventory `lib/locales/pending-release.json`. Run without `--write` to check for a stale inventory in CI.
2. Translate each new key in the other nine JSON catalogs. A direct translation API may propose a batch; a fluent reviewer must approve tone, UI length and meaning. Preserve keys and `{placeholders}` exactly. Do not copy English into every locale merely to clear a check.
3. Run `npm run test:security` and `npm run typecheck`. The localization tests check the declared fallback inventory and placeholder consistency; they cannot prove translation quality.
4. Re-run the inventory after adding translations. Before public launch `pending-release.json` must be empty for all nine languages; `npm run verify:release` deliberately rejects pending new copy.
5. Test every screen in all languages at large system text and narrow width, including age/rules/errors/OTP/delete/share/Admin copy. Keep RTL layout, accessibility labels, localized date/number display and explicit UTC boundaries correct.
6. Review privacy/terms independently for launch markets. Catalog completeness does not mean legal documents have been translated or legally approved.

Owner decisions/services and native review are listed in [the joint launch checklist](launch-checklist.md). These steps do not require adopting an AI agent platform.
