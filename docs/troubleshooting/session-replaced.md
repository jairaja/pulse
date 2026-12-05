# Signed-out reads work, but signed-in reads return SESSION_REPLACED

5 December 2026. Diagnostic guidance based on repository inspection and the user's reported behavior; **not a confirmed inspection of the hosted project**. Do not disable the pre-request guard, grant broader access, manually create a lease or delete user/session/vote data to make this error disappear.

## Meaning

Supabase Auth verifies an email/session. Pulse separately stores one authorized account/session/device lease in `private.account_sessions`. Authenticated REST requests call `public.check_account_lease` before the target RPC. A missing/mismatched/revoked Pulse lease raises `SESSION_REPLACED`; the name also covers a session that never completed Pulse activation, not only an actual second-device login.

Anonymous public reads have no account JWT to compare and are permitted. Logging out can therefore make Today/Brewing readable even though authenticated requests were denied. This demonstrates an authorization-path difference, not that the network/database was disconnected or that the guest has a separate database. Development fixtures are shared server data and do not repair login authorization.

The intended current sequence is account gateway `begin` → server OTP `verify`/bind → post-OTP CAPTCHA → gateway `complete` → `complete_account_auth` activates lease/import atomically → client persists session. An old/direct `signInWithOtp`/`verifyOtp` client or standard email link can establish a provider session without completing this Pulse sequence.

## Strong version clue

“Refresh scheduled preview” belongs to the retired administrator-scheduled preview. The current `app/brewing-questions.tsx` has community refresh instead; that old phrase remains only as unused translation keys. Seeing it rendered indicates the running bundle differs from this implementation (old APK, old checkout, another Metro folder/server, stale update or fork). The old preview RPC intentionally returns no rows for compatibility.

The current app also verifies `session_status` during restore and while active, normally resetting a replaced lease. A permanently signed-in old UI with a raw `SESSION_REPLACED` connectivity message is consistent with a mismatched client. A hosted activation/guard issue remains possible until actual request/version evidence is checked.

## Checks in order

1. Record whether the client is Expo Go or a preview/development binary, its build ID and source commit. Confirm its public URL/key target **PulseAppDevelopment / `vhijucbgagshbydhjvlz`**. A preview binary uses its EAS build environment; editing local `.env` does not change an installed APK.
2. In local repository root run `git log -1 --oneline` and `git grep -n 'Refresh scheduled preview' -- app`. Current reviewed source should not render that control. Review/update the checkout to the current main code; do not overwrite uncommitted work blindly.
3. For Expo Go: close old Metro servers, start from the correct Pulse folder with `npx expo start --go --clear`, and scan the newly printed QR. For preview: build/install the current `preview` APK with its correct hosted settings. Changing Metro cannot update a bundled preview APK.
4. Confirm deployed `account` and `community-action` functions match the current source, not merely that endpoints with those names exist. Apply reviewed pending migrations only when needed; the user's existence/migration checks already establish that the named RPCs/history are present.
5. Log out and initiate a fresh code flow in the updated app. Complete post-OTP CAPTCHA. In account-function invocation evidence, distinguish `begin`, `verify` and `complete`; OTP verification alone is insufficient. Do not log raw bodies containing codes/tokens for diagnosis.
6. Check Settings, Today and Brewing. Expected: no scheduled-preview button, a current Pulse lease and successful authenticated reads. Guest/member see the same public live question where it exists.
7. If it still fails, collect the source/build ID, whether CAPTCHA appeared, safe `account` invocation statuses/errors and whether a lease row exists. Query below is read-only and can run in the development SQL Editor. Copy the account UUID from Authentication → Users; do not post passwords/JWTs.

```sql
select
  a.session_id is not null as has_active_pulse_lease,
  exists (
    select 1 from auth.sessions s
    where s.id = a.session_id and s.user_id = a.account_id
  ) as matching_provider_session_record,
  a.started_at,
  a.last_active_at
from private.account_sessions a
where a.account_id = 'YOUR_TEST_ACCOUNT_UUID'::uuid;
```

No rows means no Pulse lease row. A null session means a revoked/ended lease. A matching provider session record is useful evidence but does **not** prove the currently running app is using that session ID. Private table existence/SQL Editor success does not simulate the mobile JWT or verify its active lease. Compare those only through appropriately scoped diagnostic tooling; never publish tokens.

## Read-only data check

To distinguish missing public data from failed authentication:

```sql
select (clock_timestamp() at time zone 'utc')::date as server_utc_day;

select id, asked_on, status
from public.questions
where asked_on = (clock_timestamp() at time zone 'utc')::date;

select status, count(*)
from public.question_submissions
group by status;
```

Today needs a current-UTC-day live row. Brewing needs open/published submissions; pending/private or already-selected rows are not public cards. The existing development-cycle script can populate fixtures in development using a spare verified author. Its fixtures can occupy that author's daily submission slot. Do not rerun seeds or edit daily results to fix `SESSION_REPLACED`: the authorization failure must be resolved independently.
