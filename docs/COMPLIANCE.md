# Compliance & Legal Risk Register

> ⚠️ Written by an AI assistant from public sources in Dec 2026. **Not legal advice.** Have a UK solicitor review this file and everything in `docs/legal/` before launch. Markets: UK at launch. The wording is "EU-ready" so expanding later is cheap.

## 1. Laws that apply and what we do about each

| Law / regime | Applies because | What we do |
|---|---|---|
| **UK GDPR + Data Protection Act 2018, as amended by the Data (Use and Access) Act 2025** | We process personal data of UK users | Privacy policy, `DATA_RULES.md`, DPA for customers, DSAR process, breach process, ICO fee |
| **PECR** (cookies + electronic marketing), amended by DUAA 2025 | Website cookies, marketing emails, release emails | Necessary cookies only at launch; opt-in marketing; double opt-in for subscribers |
| **ICO data protection fee** | UK controller processing personal data electronically | Pay tier 1 (£52/yr, £47 by DD) unless the ICO self-assessment says we're exempt; show the registration number |
| **Digital Markets, Competition and Consumers Act 2024** (unfair practices, fake reviews, drip pricing) | Marketing to anyone who may be a consumer (sole-trader devs count) | No fake or incentivised-but-hidden reviews; no unbacked claims; total price clear incl. or explicitly excl. VAT |
| **Consumer Contracts Regs 2013 / Consumer Rights Act 2015** | Sole traders and individuals can buy | Paddle (merchant of record) handles the 14-day withdrawal right; our refund policy goes beyond it |
| **Electronic Commerce Regs 2002 + Companies (Trading Disclosures) Regs 2008** | Commercial website run by a company | Footer and legal pages show legal name, company number, registered office, place of registration, email, VAT number |
| **Equality Act 2010** | Service provided to the public | WCAG 2.2 AA (`ACCESSIBILITY.md`) |
| **Copyright, Designs and Patents Act 1988 / trademarks** | Fonts, icons, images, code, name | §7 licence rules; trademark search before launch |
| **Online Safety Act 2023** | *Possibly*, if users can see other users' content | v1 avoids user-to-user features (no comments/reactions on public changelogs). Ask the solicitor whether hosted customer changelog pages create any duty |
| **EU GDPR / EU representative** | Only once we target EU customers | Wording already EU-compatible; appoint an EU representative if we start targeting the EU |
| **European Accessibility Act** | Mainly consumer services; micro-enterprise service providers exempt | Not applicable to B2B v1. AA build covers it anyway |
| **EU AI Act transparency** | AI-generated text published to inform the public on matters of public interest | Changelogs are unlikely to qualify. We label AI drafts in-product anyway and leave final wording to the customer |

## 2. Do we need cookie consent?

**At launch: no banner needed, as long as we stick to the plan.** Sentry's browser SDK runs in errors-only mode (no performance tracing, no replay), sets no cookies, and scrubs personal data before sending (DAT-06). PECR has always exempted *strictly necessary* cookies. Our launch cookies are the session cookie, the CSRF/Server Action machinery, Turnstile's bot check and Paddle's checkout cookies (only when someone opens checkout). The cookie policy still has to *list* them.

**If we add analytics later:** the DUAA 2025 added consent exemptions for low-risk cookies, including analytics used purely for aggregate statistics to improve the service, provided users are told and can object. **But** the EU has no such exemption. Visitors from the EU would still need opt-in consent for analytics cookies. **Recommendation:** use cookieless analytics (no storage on the device), which needs no consent anywhere, or add a consent banner at the same time as analytics. Advertising/retargeting pixels always need consent: **banned in v1**.

## 3. Refunds (Paddle)
- Paddle is the reseller and merchant of record. Our terms must say so ("Our order process is conducted by our online reseller Paddle.com. Paddle.com is the Merchant of Record for all our orders.").
- Paddle requires us to publish terms, a refund policy and a privacy notice, with the buyer accepting terms before purchase.
- Consumers get a 14-day statutory withdrawal right on the first payment of a subscription (and in the UK, again on annual auto-renewals). Paddle administers this.
- **Our policy:** 30-day money-back on the first payment for any customer; cancel anytime, effective at period end; no partial-period refunds after that except for faults or as required by law. Draft in `legal/REFUND_POLICY.md`.

## 4. Consent on every form

| Form | Required | Optional (unticked) |
|---|---|---|
| Sign-up | "By creating an account you agree to the Terms and acknowledge the Privacy Policy" + links (not a pre-ticked box) | Product news emails |
| Checkout (Paddle) | Accept Terms + Refund Policy (Paddle UI + our link) | — |
| Contact / support | Privacy notice line: what we do with the message, retention | — |
| Changelog subscribe | Double opt-in, a notice naming the *customer's* company as sender, and Mergeletter as processor | — |
| Invite teammate | Notice that we'll email the invitee once on the inviter's behalf | — |

Each consent records: form, text version, timestamp, hashed IP (`consents` table). Exact wording: `legal/FORM_CONSENT.md`.

## 5. Claims & reviews policy (no fake reviews, nothing we can't back up)

| Rule | Example ✅ | Example ❌ |
|---|---|---|
| Every factual claim links to evidence in `docs/claims-register.md` | "Data stored in London (Supabase eu-west-2)" | "Bank-level security" |
| No certifications we don't hold | "We follow OWASP ASVS guidance" (if true) | "GDPR certified", "SOC 2 compliant" |
| No uptime/speed numbers without measurement | "Median draft time last 30 days: 8 s" (from our metrics) | "99.99% uptime", "10× faster" |
| AI described honestly | "AI-drafted, you approve every word" | "Perfect release notes automatically" |
| Reviews only from verified customers, with permission, unedited in meaning; incentives disclosed; negative reviews not suppressed | Named customer quote + date + link | Invented personas, "Sarah, CTO" stock photos, AI-written testimonials |
| No customer logos without written permission | — | GitHub/Vercel logos implying endorsement |
| Comparisons with competitors must be accurate and current, with a date | "As of Dec 2026, X has no approval step" (checked) | "The only AI changelog tool" |

Under the DMCC Act, fake reviews became a banned practice from 6 April 2025, and the CMA can fine up to 10% of global turnover.

## 6. Website details block (placeholders until you send them)
```
[LEGAL NAME] Ltd · Registered in England & Wales, company no. [NUMBER]
Registered office: [ADDRESS] · VAT no. [VAT or "not VAT registered"]
Contact: [hello@domain] · Privacy: [privacy@domain] · ICO registration: [ZA…]
Mergeletter is a trading name of [LEGAL NAME] Ltd. Payments are processed by Paddle.com, our Merchant of Record.
```
Shown in the footer of every page and at the top of the Terms and Privacy Policy.

## 7. Copyright & licensing
- **Fonts:** Inter or Geist (OFL). Not SF Pro or New York (Apple platforms only).
- **Icons:** Lucide (ISC). Not SF Symbols. GitHub's mark only per GitHub's logo guidelines.
- **Images:** our own, or properly licensed with the licence recorded in `docs/assets-register.md`. No images of real people without a release. No scraped images.
- **Code:** dependency licence scan in CI. Allow MIT/BSD/Apache-2.0/ISC/OFL/MPL-2.0. Flag LGPL. Block GPL/AGPL in anything we distribute.
- **AI output:** customers own their drafts and releases (Terms). We don't claim ownership of customer content.
- **Our copy:** original. Competitor wording never copied.

## 8. Other risks I've flagged (and the fix)

| Risk | Fix |
|---|---|
| Operating as a sole trader = unlimited personal liability | Incorporate a Ltd before taking money |
| Product name infringement | Trademark/Companies House/domain checks (checklist A) |
| Vercel Hobby plan is non-commercial | Vercel Pro before launch |
| Supabase built-in email unusable in production | Resend custom SMTP + SPF/DKIM/DMARC |
| Customers' private repo data in our AI prompts | Minimal fields, opt-in diffs, DPA disclosure, no training |
| Sending email for customers → spam complaints harm our domain | Separate sending subdomain for release emails, double opt-in, suppression list, per-workspace send caps |
| Sole-trader buyers are consumers | Paddle handles withdrawal rights; we don't claim "B2B only" as a way to remove consumer rights |
| Liability for AI-written errors in customers' public changelogs | Terms: customer approves and is responsible for published content; human approval enforced in product |
| GitHub App terms / rate limits | Follow the GitHub Marketplace developer agreement if listed; respect API rate limits with backoff |
| Founder as single point of failure | Documented runbooks, phone alerts, rollback drill |
| No insurance | Get PI + cyber insurance quotes before the first B2B contract |

## 9. Name clearance (Mergeletter): status
- Web search (Dec 2026): no software product found under this name. ShipNotes, Changeloop and Tidemark were rejected (taken or confusable).
- **Still to do (founder):** UK IPO search (classes 9 & 42), EUIPO if the EU is likely, Companies House, `.com`/`.co.uk`/`.io` domains, GitHub org name.

## 10. Sources
- CMA, *Fake reviews: CMA208* (Apr 2025): https://www.gov.uk/government/publications/fake-reviews-cma208
- GOV.UK, *Data (Use and Access) Act 2025: data protection and privacy changes*: https://www.gov.uk/guidance/data-use-and-access-act-2025-data-protection-and-privacy-changes
- ICO, *Data protection fee*: https://ico.org.uk/for-organisations/data-protection-fee/
- Paddle, *Refund Policy*: https://www.paddle.com/legal/refund-policy · *Seller handbook*: https://paddle.com/seller-handbook/
- Supabase, *Password security*: https://supabase.com/docs/guides/auth/password-security · *Rate limits*: https://supabase.com/docs/guides/auth/rate-limits · *Custom SMTP*: https://supabase.com/docs/guides/auth/auth-smtp
- Siteimprove, *EAA FAQ* (B2B scope): https://siteimprove.com/en/blog/the-european-accessibility-act-frequently-asked-questions/
