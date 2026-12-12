# Launch Checklist

> Nothing goes to real customers until every **Blocker** is ticked, with a link to evidence (PR, test run, screenshot, receipt). "Should" items can be deferred with a written reason.

## A. Business & legal — Blockers
- [ ] Final product name cleared: UK IPO trademark search (classes 9, 42), Companies House, domain, GitHub org/npm/social handles
- [ ] Trading entity set up (Ltd recommended) and details added to the footer and legal pages: legal name, company number, registered office, contact email, VAT number if registered
- [ ] ICO data protection fee paid (tier 1 is £52/yr, £47 by Direct Debit) and registration number added to the privacy policy
- [ ] Paddle seller account approved. Terms, refund policy and privacy policy published and linked at checkout, with the "Paddle is the Merchant of Record" wording
- [ ] Privacy policy, terms, cookie policy, refund policy, acceptable use, DPA, sub-processor list: reviewed by a UK solicitor
- [ ] Accessibility statement published
- [ ] Claims register complete: every marketing claim has evidence, or it's removed (`COMPLIANCE.md` §5)
- [ ] No reviews or testimonials on the site unless from real, verifiable customers with permission, and any incentives disclosed
- [ ] Licence scan clean. Fonts, icons and images licensed for web use (no SF Pro or SF Symbols on the web)
- [ ] DPAs accepted with every sub-processor and transfer mechanisms recorded (`DATA_RULES.md` §4)
- [ ] Should: professional indemnity + cyber insurance quote

## B. Security — Blockers
- [ ] Session cookies verified `HttpOnly; Secure; SameSite=Lax`. Nothing in `localStorage` after login (automated test green)
- [ ] Admin routes reject non-admins and `aal1` admins (automated test green)
- [ ] TOTP enrol/verify/recovery codes work. Owners and admins forced to enrol (enforced in `requireUser`: no factor → only the Security page works)
- [ ] LOG-24 new-device sign-in email is live (needs Resend)
- [ ] LOG-36 emailed confirmation before a 2FA factor can be removed is live (needs Resend)
- [ ] Hosted Supabase auth settings match `supabase/config.jsonc`: email templates copied from `supabase/templates/`, custom SMTP (Resend), minimum password length 12, email confirmations on, secure password change on, TOTP enrol + verify on, max 2 factors, OTP expiry 30 min, **CAPTCHA off** (SEC-21), **"Enable IP address forwarding" on** (Authentication → Rate Limits) so `Sb-Forwarded-For` is honoured (SEC-21)
- [ ] On staging, verify Supabase applies its per-IP auth limits per `Sb-Forwarded-For` (not per server) and that email confirmation is still required when calls carry the secret key
- [ ] `SUPABASE_SECRET_KEY` set in Vercel (server-only): needed for IP forwarding, recovery codes, consent records and the audit log
- [ ] Rate limits live on login, sign-up, reset, OTP send/verify, subscribe (automated tests green)
- [ ] HIBP leak check live server-side. Client checklist matches the server policy
- [ ] Turnstile live on sign-up, subscribe, and login-after-failures
- [ ] CSP + security headers score A on securityheaders.com (or equivalent)
- [ ] RLS on every table. pgTAP isolation suite green. Supabase Security Advisor shows no errors
- [ ] Custom SMTP configured (Resend). SPF, DKIM and DMARC on the sending domain. Supabase email rate limit raised deliberately
- [ ] Webhook signature tests green (GitHub, Paddle)
- [ ] Separate staging/production keys. gitleaks clean. Production keys not in CI or agents
- [ ] Branch protection on `main`: required checks, 1 human approval, no force-push. Agents can't merge
- [ ] Backups: Supabase Pro **or** nightly encrypted dump running, **and one restore tested**

## C. Reliability & monitoring — Blockers
- [ ] Load test passed: 100 sign-ups in 1 second and the bot flood scenario, **before/after report committed** (`TESTING.md` §5)
- [ ] Sentry on client, server and edge functions, with PII scrubbing verified
- [ ] Alert routing tested end-to-end with a deliberate test error → Slack, email and phone push all received
- [ ] Uptime monitor on `/`, `/login`, `/api/health` → same channels
- [ ] Triage agent tested on a planted bug: opens a PR with a failing test + fix, doesn't merge
- [ ] Rollback drill: promote the previous Vercel deployment in under 5 minutes
- [ ] Spend alerts: Vercel spend cap, Supabase usage, Anthropic budget limit, Resend quota

## D. Product quality — Blockers
- [ ] WCAG 2.2 AA: axe clean on all key pages, plus a manual keyboard-only pass and a screen-reader pass (VoiceOver or NVDA) of sign-up → connect GitHub → approve → publish
- [ ] `prefers-reduced-motion` honoured by all 13 animations
- [ ] All 13 motion behaviours + concentric radius tokens implemented per `DESIGN_SPEC.md`
- [ ] Every form has a visible label, error text, correct `autocomplete`, and the consent wording from `legal/FORM_CONSENT.md`
- [ ] All images have meaningful alt text or `alt=""` if decorative
- [ ] AI drafts are labelled as AI drafts. Nothing publishes without human approval
- [ ] Should: Lighthouse performance ≥ 90 on marketing pages

## E. Day-one operations
- [ ] Support email monitored. Privacy email (for data requests) monitored
- [ ] Incident runbook printed or pinned
- [ ] Status page (free tier) linked in the footer
- [ ] Schedule `select private.purge_webhook_deliveries();` daily with pg_cron in the production Supabase project (DAT retention, PR #7)
