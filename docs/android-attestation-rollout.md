# Android Play Integrity implementation and owner setup

6 December 2026. The repository implements Google's **Standard Play Integrity** request-hash flow using the official `@expo/app-integrity` SDK 57 native module. It is not merely a client device flag. No Google credentials, Cloud/Play Console configuration or real verdict were supplied/tested in this implementation session.

## What is enforced

- The server issues a fresh UUID challenge with a two-minute expiry, binding a hash of the installation credential, HMACed recognized-device signal, verified account/session (or permitted guest), action purpose and existing action/CAPTCHA binding.
- The Android native module requests an integrity token for that server request hash. The app sends the opaque token with the action; it does not decode or self-approve it.
- The server signs a short-lived service-account OAuth assertion, obtains an access token, and calls Google's `decodeIntegrityToken`. It requires the exact expected package, only configured SHA-256 certificates, minimum version code, `PLAY_RECOGNIZED`, a fresh matching `requestHash`, `MEETS_DEVICE_INTEGRITY`, and `LICENSED` by default. Optional strong-integrity policy can be enabled after compatibility review.
- It atomically consumes the matching challenge before the protected write. Concurrent/replayed proofs cannot buy another action. A failed write requires a new challenge/token/CAPTCHA; receipt recovery remains read-only and uses the existing authorization rules.
- Challenge issuance has a 30/hour recognized-device cap and a configurable project-wide per-minute budget, since client identifiers can be rotated. The default global budget is 300/minute. Size/time limits apply; provider tokens/private keys never enter logs or DB storage.
- Challenges expire quickly and issuance purges evidence older than expiry plus one day. Account deletion cascades that account's challenge evidence. Daily duplicate protections are independent and must remain after account deletion.

Daily votes and Brewing submit/edit/upvote are covered. OTP login and account deletion retain their current own identity/CAPTCHA/recent-login checks; they are not falsely claimed to be platform-attested by this rollout.

## Enforcement modes and the iOS boundary

`private.device_attestation_policy.android_mode` defaults to **`off`** so the existing development flow can be tested without Google credentials or Play distribution. Off means **no attestation guarantee**, not a successful verdict. Missing/unreadable policy fails closed in the server action path.

Setting Android mode to `required` requires verified Android evidence on these protected writes. Because a modified Android client can simply claim `deviceEvidence.platform='ios'`, the server cannot safely exempt unverified iOS requests. **While iOS App Attest server verification is unimplemented, required mode also blocks iOS protected writes with an explicit setup-required error.** Public browsing and receipt recovery remain available subject to their usual permissions.

Both stores are intended to launch together. Therefore the public launch remains blocked until iOS App Attest's certificate-chain/nonce/key registration, assertion signature/counter checks, account/device/action binding and physical-device testing are complete. Do not flip production enforcement and claim cross-platform readiness merely because Android code exists. No fake iOS verifier is included.

Attestation proves application/device signals for a request; it does not provide a permanent device ID, establish a unique person or replace database account/device uniqueness, CAPTCHA or abuse controls. Multiple physical devices/accounts remain a separate threat model.

## Owner setup, in order

1. Enroll in Google Play Console and create the app with Android package **`com.pulse.worldtoday`**. Set up Play App Signing. Keep the package identifier stable.
2. In Play Console's App integrity/Play Integrity area, link the intended Google Cloud project and enable/configure Play Integrity API access according to the current Console instructions. Record the numeric Cloud project number, not its display name/project ID.
3. Create a server-only Google Cloud service account with the access Google currently requires for Play Integrity decoding on the linked project. Enable the relevant API and grant only required permissions; follow the official Console/Cloud instructions rather than broad owner access. Provision its JSON private key securely for this Edge implementation, or adapt transport to your approved workload identity system before using it. Never put that JSON in EAS public variables, a mobile bundle, GitHub or chat.
4. Save it as hosted Supabase Edge secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` in the chosen test project. Keep independent production credentials. The function also needs Supabase's server-injected service/anon variables and the existing stable server device pepper.
5. Apply migration `202612060005_android_attestation.sql` after migrations 001–004. Deploy `device-attestation`, updated `vote`, and updated `community-action` to the same project. Their JWT verification is performed by the handlers (function config uses `verify_jwt=false`); the challenge function permits a guest only for an allowed daily vote.
6. Build a **new native Android binary** containing `@expo/app-integrity`. Expo Go or an old APK cannot gain this native module from a JavaScript refresh.
7. Upload the store AAB to an internal/closed Play track, enroll testers and install **from Google Play**. A sideloaded APK is not sufficient for the default `LICENSED`/recognized-app policy.
8. In Play Console copy the **app-signing certificate SHA-256**, not merely the upload/EAS preview certificate. Obtain the uploaded version code. The policy accepts colon-separated hex, plain 64-character hex or Google's base64url SHA-256 digests; store the actual trusted certificate(s), not a sample.
9. In test SQL Editor configure the policy. Replace every placeholder; do not apply this to production or iOS testers without acknowledging the required-mode iOS block:

   ```sql
   update private.device_attestation_policy
   set cloud_project_number = 'YOUR_NUMERIC_CLOUD_PROJECT_NUMBER',
       package_name = 'com.pulse.worldtoday',
       certificate_sha256 = array['YOUR_PLAY_APP_SIGNING_SHA256'],
       minimum_version_code = 1, -- set to your actual minimum accepted release code
       require_licensed = true,
       require_strong_integrity = false,
       challenge_limit_per_minute = 300, -- tune to agreed staging budget/traffic
       android_mode = 'required',
       updated_at = clock_timestamp()
   where singleton;
   ```

10. Complete real tests: licensed installed app succeeds; altered certificate/version/package/hash, expired/reused proof, unrecognized/sideloaded app, missing device integrity and provider outage fail; simultaneous proof consumption permits at most one; forged iOS flag fails while iOS verification is absent. Test receipt recovery after response loss and action-binding mutations.
11. Observe Google quota/errors/latency and the local challenge budget during an agreed staging load test. Do not log integrity tokens, OAuth assertions/private keys or device identifiers. Add operational alerts and a named owner. Do not weaken verdict checks just to make a sideloaded test pass.
12. Only after both platform verification paths and store-distributed tests pass, approve production enforcement. Reconfigure production separately, stage rollout, and document recovery policy. Returning to `off` removes attestation assurance and is not a silent safe production fallback.

Setup entry points: [Google Play Integrity](https://developer.android.com/google/play/integrity), [Expo App Integrity](https://docs.expo.dev/versions/latest/sdk/app-integrity/). UI names/permissions/quotas can change; no current dashboard entitlement or pricing was independently verified here.

## Evidence boundaries

Automated tests exercise the actual pure verdict validator, package/certificate/hash/time/verdict substitutions, Google OAuth RSA signing and decode transport through an injected fake provider, strict session/purpose/device binding, replay/expiry and spoofed-platform refusal. SQL tests exercise challenge grants and one-use semantics. These do not establish real Google licensing/device verdicts or signed-APK behavior. Physical Play-distributed acceptance remains owner work with credentials and devices.
