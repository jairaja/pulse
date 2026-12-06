# Owner review and publication of legal disclosures

The application and website share `content.json`, version `2026-12-06`. This is a product-specific **draft**, not legal advice or a claim that an unspecified jurisdiction's requirements are met. The owner must review it against the implemented/deployed behavior before public launch.

The owner has identified a UK individual developer and public contact `hi@pulsetoday.app`. A registered company has not yet been established. **Do not use BetterWorld or BetterWorldApps as an invented legal entity.** The individual's legal name remains required configuration; verify the contact inbox works before publication. A future company change needs a reviewed operator/terms/privacy update.

Review at least: real operator legal identity and applicable jurisdiction; a working attended support/privacy inbox and any required postal/contact disclosure; audience/minimum-age policy; actual hosting/AI/mail providers and international transfers; applicable lawful bases/consent, request deadlines and complaint rights; exact retention/cleanup jobs; treatment of accepted ballots/public questions after deletion; operational log/backups; optional analytics withdrawal; store Data Safety/App Privacy and any third-party AI disclosures. Do not promise anonymization when records remain linkable through a security identifier. Verify the actual cleanup schedule and backup retention, not only source code.

## Publish only after review

Set these **Cloudflare Worker runtime variables** after approval:

```dotenv
LEGAL_OPERATOR_NAME=YOUR_REVIEWED_LEGAL_OPERATOR
LEGAL_CONTACT_EMAIL=YOUR_ATTENDED_SUPPORT_INBOX
LEGAL_EFFECTIVE_DATE=YYYY-MM-DD
LEGAL_APPROVED_VERSION=2026-12-06
LEGAL_OPERATOR_COUNTRY=GB
LEGAL_MINIMUM_AGE=16
```

Use the corresponding `EXPO_PUBLIC_LEGAL_OPERATOR_NAME`, `EXPO_PUBLIC_LEGAL_CONTACT_EMAIL`, `EXPO_PUBLIC_LEGAL_EFFECTIVE_DATE`, and `EXPO_PUBLIC_LEGAL_APPROVED_VERSION` for the app build's local policy viewer. These public values are not secrets. Policy publication does not alter SMTP, Auth redirects or mobile deep-link configuration.

The proposed initial minimum age is 16, configurable only after review. The active versioned community rules are the canonical runtime participation rule; the app/website legal age display must match it. The legal publication helper accepts reviewed ages 16–18; lowering the age requires an explicit implementation/privacy review. A checkbox is self-attestation, not verified age. A 16+ gate does not remove protections that can apply to 16–17-year-olds under UK or other applicable rules. Review audience targeting, AI data handling, moderation/reporting and analytics before approving release.

The website routes `/privacy`, `/terms`, `/delete-account`, `/support` return 503/noindex until identity, a syntactically valid contact, a real ISO date and the approved version are configured. This gate prevents accidentally presenting a generated draft as an approved policy. It does not verify inbox delivery, legal correctness or owner identity; those are human release checks. Unreviewed app builds must display a draft warning and cannot pass the explicit release-readiness gate.

The deletion page offers an email request without requiring the app. Provision and staff that inbox first. Email transport (Resend SMTP) does not create an inbox. No automatic web-authentication/deletion endpoint or identity-verification bypass is introduced. Operators must use a documented secure ownership verification process and the supported deletion worker, retain the minimum request/audit evidence and meet applicable deadlines. Never fulfil a deletion solely because a message's claimed From address matches an account.

Review native-language legal translations separately. The initial source is English; do not label it as an approved translation in all ten languages. Use versioned translated documents reviewed by an appropriate qualified person when required for launch markets.

## Retention review

The deletion migration's explicit product retention is the source of truth: account/private data removal, preservation of deidentified accepted votes/finalized counts, same-day device protection until next 00:00 UTC, bounded cleanup of older device links/registrations and scrubbed deletion jobs. The exact implementation/retention documentation from the deletion change must agree with this draft before setting approval variables. These choices are not universal "industry standards"; assess purpose and legal obligations for the actual operator.
