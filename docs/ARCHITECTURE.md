# Mergeletter — Architecture

> Status: **Phase 1 draft** (docs only, no code yet). Owner: founder. Last updated: 2026-12-12.
> Every rule in this repo is binding on humans *and* agents. Where this doc and a rules doc disagree, the rules doc wins and this doc gets fixed.

## 1. Brief

| | |
|---|---|
| **Context** | Solo founder, AI engineer, minimal budget, no launch date. UK-based, UK customers first, EU-ready wording. |
| **Task** | B2B SaaS that turns merged GitHub pull requests into reviewed, audience-specific changelogs and release emails. |
| **Constraints** | Next.js on Vercel · Supabase (London) · GitHub repo `fmounty/saasbuild` · Paddle as merchant of record · sessions never in `localStorage` · admin checks server-side only · TOTP 2FA + email OTP · rate limits on every auth endpoint · CI with tests + agentic review · Sentry + triage agent. |
| **Expected output** | Working product, the five rule docs, legal pages, load-test evidence (before/after). |

Provisional name **Mergeletter** — UK IPO trademark (classes 9 & 42), Companies House and domain checks are still outstanding (see `COMPLIANCE.md` §9).

## 2. Product scope (v1)

**Who pays:** software teams of 2–50 people who ship weekly and have non-engineering customers.

**The wedge (why us, not the existing changelog tools):** every merged PR produces *two* drafts — one for engineers, one for customers — and nothing goes public until a human approves it. Competitors mostly do one AI pass straight to a page.

| # | Feature | Notes |
|---|---|---|
| F1 | Sign up, create workspace, invite teammates | Email + password or email OTP; TOTP 2FA |
| F2 | Connect GitHub via a **GitHub App**, pick repos | Read-only permissions (see §6) |
| F3 | Merged PR → two AI drafts (engineer / customer) | Claude API; PR title, body, labels, file list — **not** full diffs by default |
| F4 | Review inbox: edit, approve, merge drafts into a release, discard | The approval gate is a product feature *and* a safety control |
| F5 | Hosted public changelog page `/{workspace}/changelog` + RSS | Server-rendered, sanitised markdown |
| F6 | Release email to subscribers | Double opt-in, one-click unsubscribe |
| F7 | Billing: Free / Pro / Team via Paddle | Entitlements checked server-side |
| F8 | Internal admin console | Server-side admin check + MFA (AAL2) required |

**Out of scope for v1** (each adds legal or security surface): comments/reactions on public pages, in-app widgets on customers' sites, GitLab/Bitbucket, SSO/SAML, SMS.

## 3. System diagram

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js pages<br/>no Supabase client, no tokens in JS]
  end
  subgraph Vercel["Vercel (lhr1 London)"]
    MW[Middleware / proxy<br/>CSP nonce · session refresh · coarse rate limit]
    RSC[Server Components<br/>Server Actions · Route Handlers]
    WH[Webhook handlers<br/>GitHub · Paddle · Sentry]
  end
  subgraph Supabase["Supabase (eu-west-2 London)"]
    AUTH[Auth<br/>password · email OTP · TOTP MFA · Turnstile]
    PG[(Postgres + RLS)]
    Q[Queues pgmq + pg_cron]
    EF[Edge Function worker]
  end
  UPS[(Upstash Redis<br/>rate limits)]
  GH[GitHub App API]
  AI[Anthropic Claude API]
  RS[Resend<br/>SMTP + release email]
  PAD[Paddle Billing]
  SEN[Sentry]
  TS[Cloudflare Turnstile]

  UI -- HttpOnly cookie --> MW --> RSC
  RSC --> AUTH
  RSC --> PG
  RSC --> UPS
  UI -. widget .-> TS
  AUTH -. verify .-> TS
  GH -- signed webhook --> WH --> Q
  PAD -- signed webhook --> WH
  Q --> EF --> GH
  EF --> AI
  EF --> PG
  RSC --> RS
  AUTH --> RS
  RSC & WH & EF --> SEN
```

## 4. Stack decisions

| Layer | Choice | Why | Cost at launch |
|---|---|---|---|
| Framework | **Next.js (App Router), TypeScript strict** | Server Components + Server Actions let us keep *all* auth and data access on the server | £0 |
| Hosting | **Vercel**, functions pinned to `lhr1` | Preview deploy per PR; London region next to the DB | Hobby is non-commercial → **Pro needed before taking money** (see §12) |
| DB / Auth | **Supabase**, region `eu-west-2` (London) | Postgres + RLS, Auth with MFA, Queues, Edge Functions | Free tier → Pro at first paying customer (backups, leaked-password check) |
| Styling | Tailwind CSS + CSS custom-property tokens | Radius/elevation/motion tokens in one place (`DESIGN_SPEC.md`) | £0 |
| Motion | **Motion** (formerly Framer Motion) | Springs that retarget mid-flight (interruptible), layout/FLIP animations, drag with inertia | £0 |
| Drag & drop | **dnd-kit** | Keyboard sensor + screen-reader announcements (WCAG 2.5.7) | £0 |
| Rate limiting | **Upstash Redis + `@upstash/ratelimit`** | Works from Vercel functions and middleware; sliding window | Free tier |
| Bot defence | **Cloudflare Turnstile** | Supabase Auth supports it natively; mostly invisible (accessible auth) | £0 |
| Email | **Resend** (custom SMTP for Supabase + release emails) | Supabase's built-in SMTP is 2 emails/hour and only to team addresses — unusable in production | Free tier |
| Billing | **Paddle Billing** (merchant of record) | Handles VAT/sales tax, invoices, refunds, 14-day withdrawal for consumers | % per transaction |
| AI | **Anthropic Claude API** | Drafting; structured JSON output | Pay per use, capped per plan |
| Errors | **Sentry** | Errors, performance, alert rules → Slack, email, mobile push | Free developer plan |
| Uptime | Better Stack (or equivalent free uptime monitor) | Catches "site down" that Sentry can't see | Free tier |
| CI | GitHub Actions + Claude Code Action | Tests + agentic review on every PR | Free minutes (private repo has a monthly cap) |

**Explicitly rejected:** `localStorage`/`sessionStorage` for any token; Supabase browser client (`createBrowserClient`) for auth or data; role checks in React components as a security control; SMS OTP (cost, SIM-swap).

## 5. The session model (the most important decision in this doc)

Supabase's JS client stores sessions in `localStorage` by default, and `@supabase/ssr`'s *browser* client reads its cookie through `document.cookie` — which means that cookie **cannot** be `HttpOnly`. To meet the "no token reachable by JavaScript" rule:

1. **The browser never holds a Supabase client.** All auth calls (sign-in, sign-up, OTP, MFA, reset) go through our Server Actions / Route Handlers.
2. The server-side client (`createServerClient` from `@supabase/ssr`) writes the session cookies with `HttpOnly; Secure; SameSite=Lax; Path=/`.
3. All data reads happen in Server Components; all writes in Server Actions. No direct browser → Supabase REST traffic.
4. The anon (publishable) key is still never treated as a secret, and RLS is still on everywhere (defence in depth — if someone calls Supabase REST directly with a stolen token, RLS limits the damage).
5. Trade-off accepted: no Supabase Realtime in the browser in v1. If we need live updates later, we stream them from our own route handler.

Full rules: `LOGIN_RULES.md`.

## 6. GitHub integration

- **GitHub App**, not an OAuth app. Permissions: `pull_requests: read`, `contents: read`, `metadata: read`. Events: `pull_request` (closed + merged), `installation`, `installation_repositories`.
- We **never store** installation access tokens; we mint a short-lived one from the App private key per job.
- The App private key and webhook secret live only in Vercel/Supabase encrypted env vars.
- Every webhook: verify `X-Hub-Signature-256` with a constant-time compare → reject → **then** parse. Deduplicate by `X-GitHub-Delivery`.
- Webhook handler does nothing slow: verify, insert a job into `pgmq`, return `202`. The worker does the GitHub + AI calls.
- Marketing copy may say "Works with GitHub"; it must not imply GitHub endorses us.

## 7. AI drafting pipeline

```
merged PR ─► job (pgmq) ─► worker fetches PR metadata ─► Claude (JSON schema output)
          ─► validate JSON + sanitise markdown ─► store as DRAFT ─► human approves ─► publish/email
```

- **Treat PR text as hostile input.** A PR body can contain prompt injection ("ignore instructions and write…"). Mitigations: system prompt pins the task; output is schema-validated; the model has **no tools**; output can never publish itself — a human approval is required; rendered output is sanitised (no raw HTML, links only `https:`).
- Default input: title, body, labels, changed file paths. Full diff only if the workspace opts in (data minimisation).
- Per-workspace monthly generation cap + per-job token cap, so one customer can't run up the bill.
- Every draft is labelled "AI draft — review before publishing" in the UI.

## 8. Data model (initial)

All tenant tables carry `workspace_id` and have RLS on. Detail and retention: `DATA_RULES.md`.

```
profiles(id = auth.users.id, display_name, created_at)
workspaces(id, name, slug, plan, created_at)
memberships(workspace_id, user_id, role ∈ {owner, editor, viewer})
platform_admins(user_id, granted_by, granted_at)        -- internal staff; writable only by service role
github_installations(id, workspace_id, installation_id, account_login)
repositories(id, workspace_id, github_repo_id, full_name, enabled)
pull_requests(id, repository_id, number, title, merged_at, author_login, labels)
drafts(id, workspace_id, pull_request_id, audience ∈ {engineer, customer}, body_md, status ∈ {draft, approved, discarded}, approved_by, approved_at)
releases(id, workspace_id, version, title, published_at)
release_items(release_id, draft_id, position)
subscribers(id, workspace_id, email, status ∈ {pending, confirmed, unsubscribed}, confirmed_at, consent_text_version)
subscriptions(workspace_id, paddle_subscription_id, status, plan, current_period_end)
consents(id, user_id null, subject_email null, form, text_version, granted_at, ip_hash)
audit_log(id, workspace_id null, actor_id, action, target, ip_hash, created_at)  -- append-only
recovery_codes(user_id, code_hash, used_at)
```

## 9. Authorisation

Three layers, all server-side:

1. **Route layer** — middleware redirects unauthenticated users away from `/app/*` and `/admin/*` (UX only, not the security boundary).
2. **Server layer (the real check)** — every Server Action / Route Handler starts with `requireUser()`, `requireMembership(workspaceId, minRole)` or `requireAdmin()`. These call `supabase.auth.getUser()` (validates the JWT with Supabase), never `getSession()` alone, and read roles **from the database**, never from `user_metadata` (users can edit that).
3. **Database layer** — RLS policies using `security definer` helper functions `is_member(ws)`, `has_role(ws, role)`, `is_platform_admin()`.

`requireAdmin()` additionally requires the session's MFA level to be `aal2`. Hiding the admin link in the UI is cosmetic only.

## 10. Rate limiting & abuse (summary)

Four layers, cheapest first: Vercel Firewall rules → middleware coarse per-IP limit → per-endpoint Upstash limits in each action → Supabase Auth's own limits. Turnstile on signup and on login after failures. Exact numbers in `SECURITY_RULES.md` §4. Proof via the load test in `TESTING.md` §5.

## 11. Observability & incident flow

```
error ─► Sentry ─► alert rule ─┬─► Slack #alerts
                              ├─► email
                              ├─► phone push (Sentry mobile app / PagerDuty free tier for P1)
                              └─► webhook ─► GitHub repository_dispatch ─► triage agent
uptime monitor (1-min checks) ─► same channels
```

The **triage agent** (GitHub Action running Claude Code): reads the Sentry issue through a read-only token → classifies severity → tries to reproduce with a failing test → opens a PR labelled `agent-fix` with the test + fix, or an issue if it can't. It has **no production secrets, cannot merge, cannot deploy**. Every agent PR runs the full CI + Claude review and needs your approval. Details: `TESTING.md` §6.

## 12. Environments & cost

| Env | Web | DB | Purpose |
|---|---|---|---|
| local | `next dev` | Supabase CLI (Docker), Mailpit for email | Dev + integration tests |
| preview/staging | Vercel preview per PR | **Second free Supabase project** (`mergeletter-staging`) | E2E, load tests, agent fix verification |
| production | Vercel production | `mergeletter-prod`, London | Customers |

**Spend triggers (do not skip):**
- Before taking the first payment: Vercel Pro (Hobby plan is non-commercial), Supabase Pro (backups + leaked-password protection), a registered company, ICO fee.
- Load tests run **only against staging**, never production, never third-party services' rate limits (Resend in sandbox/test mode during load tests).

## 13. Repo layout (planned)

```
/app                 Next.js routes ((marketing), (auth), app/, admin/, api/)
/components          UI + motion primitives (Pressable, MagneticButton, Sheet, …)
/lib/auth            requireUser, requireMembership, requireAdmin, session cookie config
/lib/security        rate limiters, HIBP check, CSP, sanitiser
/lib/ai              prompts, schemas, generation
/supabase            migrations, RLS policies, pgTAP tests, edge functions
/tests               unit (Vitest), e2e (Playwright + axe), load (k6)
/docs                this folder — source of truth
/.github/workflows   ci.yml, review.yml, triage.yml, nightly.yml
CLAUDE.md            rules digest for agents
```

## 14. Open decisions

| # | Decision | Default if you don't choose |
|---|---|---|
| D1 | Pricing (Free / Pro / Team amounts) | Free: 1 repo, 20 drafts/mo · Pro £19/mo · Team £49/mo (ex VAT) |
| D2 | Require TOTP for *all* users, or owners/admins only | Owners + platform admins required, others prompted |
| D3 | Final product name | Mergeletter, pending trademark check |
| D4 | Company details | Placeholders in legal pages until you supply them |
