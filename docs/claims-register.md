# Claims register

> COMPLIANCE §5: every factual claim we publish needs evidence here, or it comes off the site. Status: **Backed** (evidence linked) · **Aim** (worded as an intention, not a fact) · **Pending** (must be true and evidenced before launch; the launch checklist blocks on these).

| Where | Claim (as published) | Status | Evidence |
|---|---|---|---|
| Home page | "drafts two versions of every change, one for engineers and one for customers" | **Pending** | Feature not built yet. Needs the drafting pipeline + test before launch. |
| Home page | "Nothing is published until someone on your team approves it" | **Pending** | Partial evidence: approval only via the audited `approve_draft` RPC (editors+, aal2 when 2FA is on), pgTAP `002`/`003`, `tests/e2e/drafts.spec.ts`. Stays Pending until the publish path exists and is shown to require `status = 'approved'`. |
| Sign-up page | "AI-drafted release notes. You approve every word." | **Pending** | Same evidence as above; also needs the drafting worker. |
| `/accessibility` | "We aim to meet WCAG 2.2 at level AA" | **Aim** | Worded as an aim. Standard defined in `docs/ACCESSIBILITY.md`. |
| `/accessibility` | "Pages are checked automatically for accessibility problems as we build them" | **Backed** | axe runs in CI on every signed-out page and on each signed-in page of the account journey (`tests/e2e/security-and-a11y.spec.ts`, `tests/e2e/auth-flow.spec.ts`). |
| `/accessibility` | Colour contrast meets WCAG ratios in light and dark mode | **Backed** (for colour tokens) | `tests/unit/contrast.test.ts` checks every text/background token pair in both themes. Doesn't cover images or third-party widgets. |
| `/accessibility` | "Sign-in never asks you to solve a puzzle, and you can paste passwords and codes" | **Backed** | Turnstile runs in invisible/managed mode; no `onPaste` blocking anywhere (`grep -r onPaste` returns nothing). |
| `/accessibility` | Respects "reduce motion" | **Backed** | Motion primitives use `useReducedMotion`; e2e suite runs a `reduced-motion` project. |
| `/accessibility` | "We'll reply within 5 working days" | **Pending** (operational commitment) | Needs a monitored support inbox before launch (launch checklist E). |
| Footer | "Payments are processed by Paddle.com, our Merchant of Record" | **Pending** | True once the Paddle seller account is approved. |
| Privacy policy | "Our main database is in London" | **Backed** | Supabase project `mergeletter-staging` in `eu-west-2`; production must use the same region (launch checklist). |
