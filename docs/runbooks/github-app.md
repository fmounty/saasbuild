# Runbook: create the Mergeletter GitHub App (founder, ~10 minutes)

The code for receiving GitHub webhooks and storing merged PRs is in place (`/api/webhooks/github`, migration `…_github_drafts.sql`). The App itself must be created by the founder because it's owned by your GitHub account.

1. GitHub → **Settings → Developer settings → GitHub Apps → New GitHub App**.
2. **Name:** Mergeletter (or Mergeletter Staging for the staging app). **Homepage URL:** the staging URL.
3. **Webhook:** active. **URL:** `https://<staging-domain>/api/webhooks/github`. **Secret:** generate a long random string (e.g. `openssl rand -hex 32`) and keep it for step 7.
4. **Repository permissions** (read-only, ARCHITECTURE §6): *Pull requests: Read*, *Contents: Read*, *Metadata: Read*. Nothing else.
5. **Subscribe to events:** *Pull request*. (Installation events are delivered automatically.)
6. **Where can it be installed:** "Any account" for production; "Only on this account" for staging.
7. Create the App, then generate a **private key** (downloads a `.pem`). In Vercel → project → Settings → Environment Variables (Production + Preview), add:
   - `GITHUB_APP_ID` — shown on the App page
   - `GITHUB_APP_PRIVATE_KEY` — contents of the `.pem` (Sensitive)
   - `GITHUB_WEBHOOK_SECRET` — from step 3 (Sensitive)
8. Delete the downloaded `.pem` from your computer once it's in Vercel (SEC-03).

What's still to build (next PRs): the "Connect GitHub" button and install callback that links an installation to a workspace (with a signed `state`), repository selection, and the drafting worker that calls `lib/ai/draft.ts` and stores drafts for review.
