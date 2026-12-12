# Threat Map

> STRIDE-style map of what could hurt Mergeletter, how likely and how bad it is, and which rule and test stop it. Re-review whenever a new integration, data type or public surface is added. Likelihood (L) and Impact (I) are scored 1–3; Risk = L×I.

## 1. Assets worth attacking
1. Customer **GitHub access** (our App installation can read private repos)
2. Customer **unreleased product information** (drafts before approval)
3. **Accounts & sessions**, especially platform admins
4. **Subscriber email lists** (personal data, spam value)
5. **Our money**: AI spend, email reputation, Vercel/Supabase quotas
6. **Our reputation & legal standing** (false claims, breach, accessibility complaints)

## 2. Trust boundaries
`Browser ⇄ Vercel` · `Vercel ⇄ Supabase` · `GitHub/Paddle/Sentry → our webhooks` · `our worker → Claude API` · `CI/agents ⇄ repo + staging`

## 3. Threats

| # | Threat (STRIDE) | Where | L | I | Risk | Mitigation (rule) | Proof (test / check) |
|---|---|---|---|---|---|---|---|
| T1 | **XSS steals the session** (I/E) | any page rendering user/AI markdown | 2 | 3 | 6 | HttpOnly cookies, no browser Supabase client (LOG-01/02), sanitiser (SEC-41/42), nonce CSP (SEC-43) | `auth.cookie.spec`, XSS payload corpus test on the renderer, CSP header test |
| T2 | **Credential stuffing / brute force** (S) | login | 3 | 3 | **9** | Per-email+IP limits, Turnstile after failures, HIBP check, TOTP (SEC-11, LOG-13, LOG-30) | `auth.ratelimit.spec`, k6 bot scenario |
| T3 | **Signup flood / one bot takes us down** (D) | sign-up, subscribe | 3 | 2 | 6 | Turnstile, per-IP + global limits with circuit breaker, edge firewall (SEC-10/12/19) | k6 100-in-1-second + bot scenarios (`TESTING.md` §5) |
| T4 | **Account enumeration** (I) | sign-up, login, reset | 3 | 1 | 3 | Identical responses + equalised timing (LOG-21, LOG-40) | `auth.enumeration.spec` |
| T5 | **Cross-tenant data leak** (I) | every query | 2 | 3 | 6 | RLS + membership checks + `workspace_id` from server (SEC-33/34) | pgTAP isolation tests per table |
| T6 | **Privilege escalation to admin** (E) | /admin, roles | 2 | 3 | 6 | Server-side `requireAdmin` + `aal2` + DB role table; never `user_metadata` (SEC-31/32) | `admin.authz.spec` (member/aal1/forged-cookie cases) |
| T7 | **Forged webhook** (S/T) | GitHub, Paddle | 2 | 3 | 6 | HMAC verify before parse, idempotency (SEC-20) | Webhook signature unit tests (bad sig → 401, replay → no-op) |
| T8 | **Prompt injection via PR body** (T) | AI pipeline | 3 | 2 | 6 | No tools/secrets for the model, schema output, human approval, sanitised render (SEC-50/51) | Injection fixture PRs in the eval suite. Output can't contain raw HTML or links outside https. |
| T9 | **AI cost blow-up** (D) | AI pipeline | 2 | 2 | 4 | Per-plan quotas, per-job token caps, provider spend alert (SEC-17/52) | Quota unit test, monthly budget alert |
| T10 | **GitHub App over-reach / key theft** (E/I) | GitHub | 1 | 3 | 3 | Read-only permissions, no stored tokens, key in env only (ARCH §6, SEC-03) | Permission manifest checked in CI |
| T11 | **CSRF on state-changing actions** (T) | Server Actions / POST | 1 | 2 | 2 | Origin checks + SameSite (SEC-45) | Cross-origin POST e2e test |
| T12 | **Leaked secret in repo or logs** (I) | repo, CI, Sentry | 2 | 3 | 6 | gitleaks, PII/secret scrubbing, separate staging keys (SEC-01/04, DAT-06) | gitleaks in CI, Sentry scrubber unit test |
| T13 | **Malicious dependency / action** (T) | supply chain | 2 | 3 | 6 | Lockfile, audits, SHA-pinned actions, no `pull_request_target` (SEC-60–62) | CI audit job, workflow lint |
| T14 | **Agent goes rogue / gets injected** (E) | review + triage agents | 2 | 2 | 4 | No merge/deploy rights, staging-only keys, untrusted-input rule, human approval (SEC-70–74) | Branch protection check in launch checklist |
| T15 | **Subscriber list abuse / spam complaints** (R) | release email | 2 | 2 | 4 | Double opt-in, unsubscribe, suppression list, per-workspace send limits (DAT-15) | `subscribe.spec`, bounce-handling test |
| T16 | **Email-based account takeover** (S) | email OTP, reset | 2 | 3 | 6 | Email OTP isn't a 2nd factor; reset still needs TOTP when enrolled; new-device alerts (LOG-33/43/24) | `reset.spec` with MFA user |
| T17 | **Session fixation / token in URL** (S) | reset & OAuth callbacks | 1 | 3 | 3 | PKCE flow via server route, tokens stripped, `no-referrer` (LOG-41) | `reset.spec` checks no token in final URL or Referer |
| T18 | **Clickjacking** (T) | all pages | 1 | 2 | 2 | `frame-ancestors 'none'` (SEC-43) | Header test |
| T19 | **Denial of wallet on Vercel/Supabase** (D) | all | 2 | 2 | 4 | Edge caching of public pages, limits, Vercel spend cap, Supabase usage alerts | Launch checklist items |
| T20 | **Data loss** (D) | database | 1 | 3 | 3 | Backups / nightly dump + restore drill (DAT-12) | Quarterly restore test |
| T21 | **Legal: misleading claims / fake reviews** (R) | marketing site | 2 | 3 | 6 | Claims register, no reviews without verification (`COMPLIANCE.md` §5) | Pre-launch claims review |
| T22 | **Legal: inaccessible site** (R) | all UI | 2 | 2 | 4 | WCAG 2.2 AA (`ACCESSIBILITY.md`) | axe in Playwright + manual keyboard and screen-reader pass |

## 4. Top 5 to watch (risk ≥ 6, most likely first)
1. **T2 credential stuffing**: attempted the moment we launch.
2. **T3 bot floods**: proven in the load test.
3. **T1 XSS → session theft**: why the cookie model matters.
4. **T8 prompt injection**: a new class of bug; the human approval gate is the backstop.
5. **T5 cross-tenant leak**: the most damaging B2B failure; pgTAP tests on every table.

## 5. Accepted risks (revisit at 100 customers)
- No WAF beyond the Vercel Firewall + Turnstile.
- No external pentest before launch. Do one before the first enterprise customer.
- Single founder = single point of failure for incident response (mitigated by phone alerts + documented rollback).
