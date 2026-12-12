# Accessibility Standard

**Target: WCAG 2.2 level AA** across the marketing site, app, emails and the public changelog pages we host for customers.

**Why it matters legally:** in the UK, the Equality Act 2010 requires reasonable adjustments for disabled users. The EU's European Accessibility Act mostly covers *consumer* services (and exempts micro-enterprises providing services), so as a B2B SaaS we're probably outside it today. We still build to AA because the requirements are cheap to meet now and expensive to retrofit.

## 1. Rules

| ID | Area | Rule |
|---|---|---|
| A11Y-01 | Alt text | Informative images: alt text that says what the image *shows or means*. Decorative images: `alt=""`. Icon-only buttons: `aria-label`. Charts: a text summary or data table. |
| A11Y-02 | Contrast | Text ≥ 4.5:1, large text ≥ 3:1, UI boundaries and focus indicators ≥ 3:1. Checked in light and dark, and with the spotlight effect on. |
| A11Y-03 | Colour | Never the only signal (password checklist uses ✓/✗ + text, errors use icon + text). |
| A11Y-04 | Forms | Visible `<label>` for every field. Errors in text, linked with `aria-describedby`, summarised at the top on submit and focused. Correct `autocomplete` tokens (`email`, `new-password`, `one-time-code`, …). Required fields marked in text. |
| A11Y-05 | Keyboard | Everything usable by keyboard alone, in a logical order. Skip link to main content. No keyboard traps. Menus/dialogs trap focus while open, return it on close, and close on `Esc`. |
| A11Y-06 | Focus | Always visible, never hidden behind sticky UI (2.4.11). |
| A11Y-07 | Targets | ≥ 24×24 px (2.5.8). Primary actions 44×44. |
| A11Y-08 | Dragging | Every drag action has a single-pointer and keyboard alternative (2.5.7). |
| A11Y-09 | Motion | `prefers-reduced-motion` honoured (DS-06). Nothing flashes more than 3 times a second. No auto-playing motion longer than 5 s without pause. |
| A11Y-10 | Auth | No cognitive tests. Paste and password managers allowed (3.3.8). |
| A11Y-11 | Timing | Toasts with actions (Undo) stay ≥ 8 s and pause on hover/focus. Session expiry warns with the option to extend. |
| A11Y-12 | Structure | One `<h1>` per page, no skipped heading levels, landmarks (`header`, `nav`, `main`, `footer`), `lang="en-GB"`. |
| A11Y-13 | Dynamic content | Route changes move focus to the page heading. Async results announced via `role="status"`. |
| A11Y-14 | Zoom & reflow | Usable at 200% zoom and 320 px width without horizontal scrolling. |
| A11Y-15 | Customer content | The public changelog template we host meets AA. The editor prompts for alt text on images. |
| A11Y-16 | Email | Release emails: real text (not images of text), alt text, sufficient contrast, plain-text part. |

## 2. Testing
- Automated: axe on every Playwright page visit (fails CI on serious/critical issues). eslint-plugin-jsx-a11y.
- Manual before launch and each quarter: keyboard-only run of core flows, a VoiceOver (macOS/iOS) or NVDA (Windows) run, 200% zoom check.
- An accessibility statement page lists known issues and a contact route for reporting barriers.
