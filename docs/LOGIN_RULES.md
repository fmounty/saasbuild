# Login Rules

> Covers sign-up, sign-in, sessions, 2FA, one-time codes, password rules, reset and recovery. IDs `LOG-xx`. Rate limits are defined in `SECURITY_RULES.md` §4 and referenced here.

## 1. Sessions — never in localStorage

| ID | Rule |
|---|---|
| LOG-01 | Session tokens (access + refresh) live **only** in cookies set by the server with `HttpOnly; Secure; SameSite=Lax; Path=/`. Never `localStorage`, `sessionStorage`, IndexedDB, JS-readable cookies, URLs or the page HTML. |
| LOG-02 | The browser bundle contains **no Supabase client**. A CI check greps the built client chunks for `supabase` auth calls and `localStorage` and fails if it finds them. |
| LOG-03 | The server validates the user on every request with `supabase.auth.getUser()` (round-trip to Supabase), not just by decoding the cookie. |
| LOG-04 | Access token lifetime 1 hour (Supabase default), refreshed by middleware. Refresh-token rotation and reuse detection stay on. |
| LOG-05 | Inactivity timeout: 7 days for members, 12 hours for platform admins. Absolute session lifetime 30 days. |
| LOG-06 | Sign-out revokes the refresh token server-side (`signOut({ scope: 'local' })`) and clears cookies. "Sign out everywhere" uses `scope: 'global'`. |
| LOG-07 | Changing password, email or 2FA settings revokes all *other* sessions. |
| LOG-08 | Auth pages send `Cache-Control: no-store`. |

## 2. Password rules (client **and** server)

Client-side rules give instant feedback. The **server enforces the same rules**, because client code can be bypassed. One shared module (`lib/security/password-policy.ts`) is imported by both.

| ID | Rule |
|---|---|
| LOG-10 | Length **12–128** characters. All Unicode allowed, including spaces. No forced "1 uppercase + 1 symbol" composition rules, because they make passwords weaker in practice (NIST SP 800-63B). |
| LOG-11 | Rejected if it contains the user's email local-part or "mergeletter", or is on a denylist of common and sequential passwords. |
| LOG-12 | Strength meter (`zxcvbn-ts`); require score ≥ 3. The live checklist shows each rule as met/unmet in text, not only colour. |
| LOG-13 | **Leak check** (fails *open*: if HIBP is down or slow, the password is accepted and a warning is logged. Availability is preferred over a hard dependency on a third party. Revisit if HIBP outages become common): on sign-up and password change, the server checks the password against Have I Been Pwned's Pwned Passwords **range API** using k-anonymity (only the first 5 chars of the SHA-1 hash leave our server; `Add-Padding: true`). Found → reject with "This password has appeared in a data breach. Please choose another." When we move to Supabase Pro, we also turn on Supabase's built-in leaked-password protection (Pro-only). |
| LOG-14 | The client-side leak check is optional UX. If added, it uses the same k-anonymity call, and the server check still runs. |
| LOG-15 | Allow paste and password managers. Fields use `autocomplete="new-password"` / `"current-password"`, with a show/hide toggle. No periodic forced resets. |
| LOG-16 | Supabase Auth password settings mirror LOG-10 (minimum length 12), so a direct API call can't bypass our rules. |

## 3. Sign-up

1. Form: email, password, Terms + Privacy acknowledgement, optional marketing opt-in (unticked). See `legal/FORM_CONSENT.md`.
2. Server Action (or the JSON API, staging only by default) → rate limits (per-IP first, then site-wide; SEC-12) → Zod validation → **Turnstile, password policy and HIBP run in parallel** (HIBP may be called even when Turnstile then fails; the k-anonymity request reveals nothing) → `auth.signUp` via the auth-only client (`Sb-Forwarded-For`). Turnstile is verified by us only.
3. Email confirmation is **required** before the account can create a workspace.
4. The response is identical whether or not the email already exists ("Check your inbox"). If it exists, that address gets a "someone tried to sign up with your email" message. This prevents account enumeration.

## 4. Sign-in

| ID | Rule |
|---|---|
| LOG-20 | Methods: email + password, or email OTP (6-digit code, 30-minute expiry, single use). Supabase uses one expiry for every email code and link, so all are 30 minutes. |
| LOG-21 | Errors are always "Email or password is incorrect". Responses are padded to a ~450 ms floor so timing reveals nothing. One exception: "please confirm your email first", which Supabase only returns *after* the password matched, so it tells nothing to someone who doesn't already know the password. |
| LOG-22 | Turnstile is required once there have been 3 **failed** sign-ins for that email from any IP in 15 minutes (`login:fail_email`). The counter never blocks by itself, so it can't be used to lock a victim out. Turnstile tokens are verified by **our server only**. Supabase's own CAPTCHA setting stays **off**, because a token can only be redeemed once. |
| LOG-23 | If the user has TOTP enrolled, the session is `aal1` until the TOTP code is verified (`aal2`). App routes require `aal2` whenever a factor exists. The database enforces the same for draft approval, discard and editing (`private.mfa_satisfied()`, pgTAP 003), so a stolen `aal1` token can't act on drafts even directly against the API. |
| LOG-24 | **(Not yet enforced: needs Resend, next PR.)** New-device sign-in sends an email notification (device, approximate location from IP, time, "wasn't you?" link). |

## 5. Two-factor authentication (TOTP) & one-time passwords

| ID | Rule |
|---|---|
| LOG-30 | 2FA uses **TOTP** (authenticator apps), via Supabase MFA. Users can register up to 2 factors (for example phone + backup device). |
| LOG-31 | **Required** for workspace owners and platform admins (D2 in `ARCHITECTURE.md`). Optional but prompted for everyone else. Enforced server-side: `requireUser` blocks an owner/admin with no verified factor from everything except the Security page, and they can't remove their last factor. |
| LOG-32 | Enrolment shows a QR code plus a manual key, and needs one valid code to finish. Then we show **10 recovery codes** once (format `XXXX-XXXX-XXXX`, no look-alike characters), stored as argon2id hashes in `recovery_codes`. They're single-use and can be regenerated at `aal2`. Supabase's own recovery codes are still experimental; revisit when they're stable. |
| LOG-33 | Email OTP is a *sign-in method* and an *email-verification method*, **not** a second factor. Someone who controls the inbox would otherwise pass both steps. |
| LOG-34 | Code fields use `inputmode="numeric" autocomplete="one-time-code"` and accept paste. Brute-force limits come from SEC-15. |
| LOG-35 | Lost device: recovery code → the lost authenticator and remaining codes are removed, other sessions are signed out → the user lands on Security settings and must set up a new authenticator. No recovery codes left → support process with identity checks and a 72-hour hold, logged in `audit_log`. |
| LOG-36 | Unenrolling a factor needs `aal2` and signs out every other session. **(Not yet enforced: the emailed confirmation step needs Resend, next PR.)** |

## 6. Password reset

| ID | Rule |
|---|---|
| LOG-40 | Request form shows the same response for known and unknown emails. Rate-limited by SEC-13. |
| LOG-41 | Every emailed link (confirm, reset, email change) is single-use, expires in 30 minutes, and lands on our `/auth/confirm` page. The token is only used when the person presses the button there (a POST), so email scanners that pre-open links can't burn it. Our server verifies it with `verifyOtp({ token_hash })`, which also works when the link is opened on another device, then sets the HttpOnly session cookie and redirects so the token leaves the URL. The page sends `Referrer-Policy: no-referrer`. |
| LOG-42 | A new password goes through the full policy + leak check (LOG-10…13). |
| LOG-43 | If TOTP is enrolled, a reset still needs the TOTP code (or a recovery code) before the account is usable at `aal2`. |
| LOG-44 | After a reset, all *other* sessions are revoked, and the user gets a confirmation email. The session that just proved control of the inbox (plus 2FA if enrolled) stays signed in. |

## 7. Accessibility of login (WCAG 2.2 — 3.3.8 Accessible Authentication)
- No puzzles or cognitive tests. Turnstile runs in invisible/managed mode, and if it ever shows a challenge, an alternative route goes through support.
- Paste and autofill are always allowed. Errors are announced (`aria-live="polite"`) and linked to their fields.

## 8. Tests that prove these rules (Phase 2)
`auth.cookie.spec` (HttpOnly/Secure/SameSite flags; nothing in localStorage after login) · `auth.enumeration.spec` · `auth.ratelimit.spec` (6th login → "too many attempts") · `auth.mfa.spec` (aal1 can't reach /app; admin needs aal2) · `password-policy.test` (shared rules, HIBP mocked) · `reset.spec` (token single-use, expiry, sessions revoked).
