# T22 — Offer an email code and a secure mobile sign-in link

Status: **DEFERRED / TODO — requested 5 December 2026.** This is a tracked requirement, not implemented functionality. Keep the working email-code flow while investigating the design. Related backlog: T13 (single-device sessions), T08/T16 (signup import/ownership), T18 (human verification).

## Visitor journey

- One email contains a readable OTP and an optional Open Pulse sign-in link.
- On a supported phone with Pulse installed, the link opens the intended app and resumes verification without typing the code. Full Pulse sign-in occurs only after server checks, post-OTP CAPTCHA and atomic session activation.
- On a laptop, show instructions to enter the code on the phone, without creating a website account/session or consuming the attempt merely by viewing the landing page.
- On a phone without the app, explain installation/code fallback. Do not promise automatic deferred sign-in after installation.
- Keep authentication-link hosting independent of the public read-only marketing website. A marketing outage must not become an authentication outage.

## Design constraints before implementation

- Adding `{{ .ConfirmationURL }}` alone is insufficient. Supabase's standard verify URL can consume the attempt before redirecting, including on a laptop or during email-link scanning. Choose a deliberately designed callback/landing flow rather than merely adding the standard link to today's template.
- Verify a single-use proof server-side; bind it to the intended request/account/origin device as appropriate. Prefer verified HTTPS app/universal links over relying solely on a claimable custom scheme. Never put reusable access/refresh tokens in query strings, analytics or logs.
- Ordinary GET requests, desktop visits, previews and security scanners must not activate a Pulse lease, evict another device, import history or consume the fallback code as a side effect. Consider an explicit continuation interaction and robust pending-attempt state; user-agent sniffing alone is not a reliable security boundary.
- Preserve independent device/account vote checks, CAPTCHA action binding, one active Pulse session, and signup-only history import from the original eligible device with the recorded consent choice. Opening on a different device must not silently import or steal the origin's guest history.
- Code/link are alternatives for one attempt: one successful completion, clear expired/used/cancelled states, safe idempotent retry after response loss, no account enumeration. Decide explicitly how cross-device clicks and repeated email requests behave.
- Keep the existing emailed-code fallback available. Do not enable links before the native callback and gateway/lease changes are deployed together.

## Acceptance checklist

- [ ] New and existing accounts: code-only fallback and supported mobile link both work on Android and iOS signed builds.
- [ ] Cold/warm app start, different email/browser apps and embedded browsers route correctly; unsupported/no-app cases explain recovery.
- [ ] Laptop, scanner and link-preview GET requests do not consume the code or create a logged-in website session.
- [ ] Expired/replayed/tampered/wrong-device proof fails safely; correct code still works if the link has only been viewed.
- [ ] CAPTCHA cancellation/failure leaves the previous device active; successful activation replaces it exactly once.
- [ ] Signup import consent/origin restriction and no-import-on-existing-login remain enforced, including races/lost responses.
- [ ] After acceptance, the account can read protected RPCs without `SESSION_REPLACED`; stale sessions remain denied.
- [ ] No OTP, token, email identity or private history leaks into URLs/logs/cache/third-party referrers; define callback Referrer-Policy/CSP and log redaction.
- [ ] Marketing-site outage, sender outage, delayed email and installation do not falsely show login success.

Implementation requires a separate review, native build/domain association setup, server integration tests and physical-device acceptance. No email-template, Auth redirect, callback, app or hosted changes are made by recording this TODO.
