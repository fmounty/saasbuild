# Data Rules

> What we store, where, for how long, who can see it, and how it leaves. IDs `DAT-xx`. Mergeletter is a **controller** for account and billing data, and a **processor** for the content and subscriber lists our customers put in their workspaces.

## 1. Data inventory & classification

| Data | Examples | Class | Role | Where | Retention |
|---|---|---|---|---|---|
| Account | email, name, password hash (Supabase), MFA factors, recovery-code hashes | Confidential | Controller | Supabase London | Life of account + 30 days |
| Workspace content | PR titles/bodies/labels, PR URL, drafts, releases | Confidential (customer IP) | Processor | Supabase London | Life of workspace + 30 days |
| PR author | GitHub username of the PR author (`pull_requests.author_login`), GitHub account login of the installation | Personal (pseudonymous) | Processor | Supabase London | Life of workspace + 30 days |
| Webhook deliveries | GitHub delivery id, event name, received time (`webhook_deliveries`) — no personal data | Internal | Controller | Supabase London | 30 days (`private.purge_webhook_deliveries()`, scheduled daily) |
| Subscribers | changelog subscriber emails, consent records | Personal | Processor | Supabase London | Until unsubscribe + 30 days (consent record kept 3 years as evidence) |
| Billing | plan, Paddle IDs, invoice links | Confidential | Controller (Paddle holds card data) | Supabase + Paddle | 6 years (UK tax records) |
| Security logs | audit_log, rate-limit events, hashed IPs | Internal | Controller | Supabase / Upstash | 12 months (audit) / 24 hours (rate-limit keys) |
| Error data | stack traces, release, route (scrubbed: no user, cookies, bodies, query strings, emails, tokens, IPs) | Internal | Controller | Sentry, **EU region (de.sentry.io)**, org `mergeletter` | 90 days |
| GitHub tokens | installation access tokens | Secret | — | **Not stored** — minted per job | Lifetime ≤ 1 hour |
| Card data | — | — | Paddle only | **Never touches our systems** | — |

## 2. Rules

| ID | Rule |
|---|---|
| DAT-01 | **Minimise.** Collect only what a listed feature needs. New personal-data fields need an update to this table and the privacy policy in the same PR. |
| DAT-02 | **Residency.** Primary data in the UK (Supabase `eu-west-2`, Vercel `lhr1`). Sub-processors outside the UK are listed in §4 with their transfer mechanism. |
| DAT-03 | **Tenant isolation.** Every tenant row has `workspace_id`, RLS is on, and a pgTAP isolation test covers every table (SEC-33). |
| DAT-04 | **Encryption.** In transit: TLS everywhere (HSTS). At rest: provider encryption (Supabase/AWS). Recovery codes and webhook secrets are hashed or encrypted at the application level. |
| DAT-05 | **IP addresses** are stored only as salted SHA-256 hashes in audit/consent tables. Raw IPs live only in short-lived rate-limit keys (24h TTL). |
| DAT-06 | **No PII in logs or Sentry.** Sentry `sendDefaultPii: false`; a `beforeSend` scrubber removes emails, tokens, cookies and request bodies; traces are streamed as spans, so `beforeSendSpan` scrubs span names and attributes too (`beforeSendTransaction` is ignored in Sentry 11 and must not be relied on). Known gap: Sentry may rename `sentry.segment.name` after the hook runs (to the parametrised route in Next.js, so no user data); re-check on SDK upgrades. Session replay is off. |
| DAT-07 | **No production data in dev/staging.** Use seed scripts and synthetic data. Agents never see production rows. |
| DAT-08 | **AI processing.** Only the fields in `ARCHITECTURE.md` §7 go to the Claude API. Customers are told in the DPA/privacy policy. Under Anthropic's commercial API terms, inputs aren't used for model training by default; re-check at account setup. |
| DAT-09 | **Deletion.** Account deletion → soft-delete + immediate sign-out → hard delete after 30 days (cron), including drafts, subscribers, and Storage objects if added later. Paddle and tax records are kept as required. |
| DAT-10 | **Export.** Users can export their workspace (JSON + Markdown) and account data from settings (UK GDPR access/portability). |
| DAT-11 | **Data subject requests** go to the privacy email. Respond within one month. Log in `audit_log`. If the request concerns a *customer's* subscriber, pass it to that customer (we're their processor). |
| DAT-12 | **Backups.** Supabase Free has limited backups. Before the first paying customer: upgrade to Supabase Pro (daily backups) **or** run a nightly encrypted `pg_dump` GitHub Action to a private bucket. Test a restore quarterly. |
| DAT-13 | **Breaches.** Follow `SECURITY_RULES.md` §10. If personal data is affected, assess the risk and report to the ICO within 72 hours where required. Tell affected customers without undue delay (and as the DPA requires for processor data). |
| DAT-14 | **Marketing email** only to people who opted in (unticked box) or under the soft opt-in for existing customers, with an unsubscribe link in every message. Product/transactional email (receipts, security alerts) isn't marketing. |
| DAT-15 | **Subscriber email** (our customers' release emails): double opt-in, consent text version stored, one-click unsubscribe (`List-Unsubscribe` + `List-Unsubscribe-Post` headers), and a suppression list honoured across all workspaces for hard bounces and complaints. |
| DAT-16 | **Cookies.** Strictly necessary only at launch (session, CSRF, Turnstile, Paddle checkout). Anything else first needs an update to `legal/COOKIE_POLICY.md` and a check against `COMPLIANCE.md` §3. |

## 3. Records we must keep (accountability)
- Record of processing activities (simple table — this doc §1 is the start).
- A DPA (data processing agreement) offered to every customer, linked from the Terms.
- A legitimate-interests assessment for security logging and product analytics.
- A DPIA screening for the AI drafting feature (likely low risk: no special-category data, human review), filed in `docs/compliance/`.

## 4. Sub-processors (publish this list on the site)

| Sub-processor | Purpose | Location | Transfer basis |
|---|---|---|---|
| Supabase | Database, auth | UK (eu-west-2) | n/a (UK) |
| Vercel | Hosting, edge | UK region + global edge | UK IDTA / UK Extension to EU-US DPF — confirm in their DPA |
| Paddle | Payments, merchant of record | UK/US | Independent controller for payment data |
| Anthropic | AI drafting | US | Check DPA + transfer terms at signup |
| Resend | Email delivery | US/EU | Check DPA |
| Sentry | Error monitoring | EU (Germany, `de.sentry.io`) | Accept Sentry DPA (EU region) |
| Upstash | Rate-limit counters | Choose EU region | Check DPA |
| Cloudflare | Turnstile bot checks | Global | Check DPA |
| GitHub | Source of PR data (customer-authorised) | US | Customer's own relationship with GitHub |

"Check DPA" rows are Phase 2 tasks on the launch checklist: sign or accept each DPA and record the transfer mechanism before launch.
