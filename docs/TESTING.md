# Testing, CI, Agentic Review & Triage

## 1. Test pyramid

| Layer | Tool | Runs | Covers |
|---|---|---|---|
| Unit | Vitest | every PR | password policy, rate-limit keys, sanitiser, radius maths, AI schema validation |
| DB | pgTAP via Supabase CLI | every PR | RLS isolation per table, helper functions, append-only audit log |
| Integration | Vitest + local Supabase (Docker) + Mailpit | every PR | auth flows, webhooks (signed fixtures), Paddle entitlements |
| E2E | Playwright + `@axe-core/playwright` | every PR | accessibility scan per page; keyboard-only paths; plus a full account journey against a real local Supabase stack + Mailpit (`auth-flow.spec.ts`): sign up → confirm → 2FA → sign in with 2FA → recovery code → password reset |
| Security | gitleaks, `npm audit`, osv-scanner, Semgrep/CodeQL, licence check | every PR | SEC-01, SEC-60–64 |
| Load | k6 | on demand + nightly against **staging only** | §5 |
| AI evals | Vitest + fixture PRs | PRs touching `/lib/ai` | output schema, tone, prompt-injection fixtures |

## 2. CI pipeline (`.github/workflows/ci.yml`)

```
lint+typecheck ─┬─► unit ─┐
                ├─► db (pgTAP) ─┼─► e2e + axe ─► ✅ required checks
                └─► security ─┘
```
- `permissions: contents: read` by default. Actions pinned to SHAs. Concurrency cancels superseded runs.
- Required checks on `main`: `lint`, `typecheck`, `unit`, `db`, `e2e`, `security`, `claude-review`.

## 3. Agentic review (`review.yml`)
- Claude Code GitHub Action on `pull_request` (never `pull_request_target`).
- Instructions: `CLAUDE.md` + `docs/*_RULES.md`. It reviews for rule violations (cite the rule ID), missing tests, accessibility regressions, and unbacked marketing claims in copy.
- Outputs: inline comments + a summary. It **requests changes** on any MUST-rule violation. Status check `claude-review`.
- It can't approve its own triage PRs (the human approval rule still applies).

## 4. Pre-merge gates for sensitive paths
`/lib/auth`, `/lib/security`, `supabase/migrations`, `.github/` → `security-sensitive` label, CODEOWNERS = founder, plus an extra review prompt focused on auth/RLS.

## 5. Load test: "100 sign-ups in the same second"

**Where:** staging only (`mergeletter-staging` Supabase + Vercel preview), with email going to Resend's test mode / a sink so no real mail is sent.

**Scenario A: legitimate burst.** k6 `shared-iterations`, 100 VUs, 100 iterations, all released at the same instant. Each does a full sign-up (form token → Server Action → Supabase Auth). Turnstile uses Cloudflare's **official test keys** on staging. Per-IP limits are bypassed only by a staging-only HMAC-signed load-test header, which the production build rejects (tested).

| Metric | Pass |
|---|---|
| Successful sign-ups | 100 / 100 (or clear "busy, retry" for anything shed by the circuit breaker, then 100% success on retry) |
| 5xx errors | 0 |
| End-to-end p95 latency | < 2.5 s **on deployed staging**. Informational in CI, where Supabase Auth's password hashing shares one runner with the database, the app and k6 |
| App overhead p95 (our code: total − Supabase Auth call, from `[signup-timing]` logs) | < 1.5 s (gated in CI) |
| Duplicate accounts / orphan rows | 0 (DB check after the run) |
| Confirmation emails queued | 100 |

**Scenario B: one bot.** A single IP fires 1,000 sign-up and 1,000 login requests as fast as possible, while Scenario A traffic runs alongside it.

| Metric | Pass |
|---|---|
| Bot requests blocked (429 from the API, "busy" in the app) | ≥ 99% after the limit |
| Legit users' p95 latency | within 20% of the Scenario A baseline |
| 5xx errors | 0 |
| Alert fired | Sentry/Slack "rate-limit spike" alert received |

**Expected failures on the first run** (from research, to be confirmed):
1. Email sending: Supabase's built-in email is 2/hour → mass `over_email_send_rate_limit`. Fix: custom SMTP + raised limit.
2. Supabase Auth's own per-IP limits trigger, because all traffic comes from one server IP. Fix: forward the end-user IP to Supabase Auth as documented and keep our own limiter in front.
3. Possible DB connection pressure. Fix: Supavisor pooled connection string in serverless functions.

**Proof format:** `tests/load/reports/YYYY-MM-DD-{before,after}.md` with the k6 summary, fixes applied (PR links) and a pass/fail table. I'll post the before/after in chat too.

## 6. Triage-and-fix agent (`triage.yml`)

```
Sentry alert ─► webhook (signed) ─► /api/hooks/sentry ─► GitHub repository_dispatch
  ─► Claude Code (staging env, read-only Sentry token)
     1. fetch issue + stack trace
     2. classify P1/P2/P3, dedupe against open agent issues
     3. reproduce: write a failing test
     4. if fixed confidently → PR "agent-fix: <issue>" with test + fix + root-cause note
        else → GitHub issue with findings
  ─► normal CI + claude-review on the PR ─► human approves/merges
```
Guards: SEC-70–74. Max 3 agent runs per hour, so a crash loop can't burn credits. The agent never touches production data.

## 7. Alerting ("tell me the second something breaks")

| Signal | Rule | Channel |
|---|---|---|
| New error type in production | first seen | Slack + email |
| Error spike | >10 events / 5 min | Slack + email + **phone push** |
| Auth failure spike / rate-limit spike (`ratelimit.*` audit rows) | Sentry metric alert | Slack + phone push |
| Site down | uptime monitor, 2 failed 1-min checks | Slack + email + phone push |
| Spend thresholds | provider budget alerts | email |
