import { expect, type Page } from "@playwright/test";
import { generateSync } from "otplib";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";

/** Shared helpers for the specs that run against a real local Supabase stack (CI). */
export const MAILPIT = process.env.MAILPIT_URL;
export const hasStack = Boolean(process.env.SUPABASE_E2E && MAILPIT);
export { generateSync };

// Each test acts as its own client IP, so parallel tests don't trip the shared per-IP limits (SEC-11/12).
// (Locally there's no proxy, so the app reads X-Forwarded-For; on Vercel it uses the unspoofable x-real-ip.)
export async function ownClientIp(page: Page) {
  const octet = () => Math.floor(Math.random() * 250) + 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${octet()}.${octet()}.${octet()}` });
}

/** Sign up and confirm via the emailed link; ends signed in on /app. */
export async function signUpAndConfirm(page: Page, baseURL: string, email: string, password: string) {
  await page.goto("/signup");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password (required)", { exact: true }).fill(password);
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await page.goto(linkFrom(await latestEmail(email, /Confirm your Mergeletter email/), baseURL));
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page).toHaveURL(/\/app/);
}

/** Enrol TOTP on the Security page (already open); returns the secret. Leaves the recovery codes screen open. */
export async function enrolTotp(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  await expect(page.getByRole("heading", { name: "Scan this QR code" })).toBeVisible();
  const secret = (await page.locator("code").first().innerText()).trim();
  await page.getByLabel("6-digit code").fill(generateSync({ secret }));
  await page.getByRole("button", { name: "Turn on two-factor authentication" }).click();
  await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  return secret;
}

export async function latestEmail(to: string, subject: RegExp, after = 0): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const { messages = [] } = (await res.json()) as { messages?: { ID: string; Subject: string; Created: string }[] };
    const hit = messages.find((m) => subject.test(m.Subject) && Date.parse(m.Created) > after);
    if (hit) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${hit.ID}`)).json()) as { HTML: string; Text: string };
      return msg.HTML || msg.Text;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no email "${subject}" for ${to}`);
}

/** Emails link to the Supabase site_url; point them at the server under test (same cookie jar). */
export function linkFrom(html: string, baseURL: string): string {
  const href = html.match(/href="([^"]*\/auth\/confirm\?[^"]+)"/)?.[1];
  if (!href) throw new Error("no confirm link in email");
  const u = new URL(href.replaceAll("&amp;", "&"));
  return `${baseURL}${u.pathname}${u.search}`;
}

export async function freshTotp(secret: string): Promise<string> {
  // Wait for the next 30-second window so a code is never reused.
  const msIntoWindow = Date.now() % 30_000;
  await new Promise((r) => setTimeout(r, 30_000 - msIntoWindow + 1_000));
  return generateSync({ secret });
}

/** CLAUDE.md "axe check for new pages": every signed-in screen is scanned as the journey reaches it. */
export async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const serious = r.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
  expect(serious.map((v) => `${label} · ${v.id}: ${v.help}`)).toEqual([]);
  // A11Y-04: no duplicate ids anywhere (several forms on one page)
  const dupes = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });
  expect(dupes, `${label}: duplicate ids`).toEqual([]);
}

export async function makePlatformAdmin(email: string) {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  const user = data.users.find((u) => u.email === email);
  if (!user) throw new Error("journey user not found");
  const { error } = await db.from("platform_admins").insert({ user_id: user.id });
  if (error) throw error;
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}


/** Seed one merged PR with a customer + engineer draft in a workspace (service role, like the drafting worker). */
export async function seedDrafts(slug: string, prTitle: string) {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data: ws, error: wsErr } = await db.from("workspaces").select("id").eq("slug", slug).single();
  if (wsErr || !ws) throw wsErr ?? new Error("workspace not found");
  const installationId = Math.floor(Math.random() * 1e9) + 1;
  const must = <T>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T; };
  must(await db.from("github_installations").insert({ workspace_id: ws.id, installation_id: installationId, account_login: slug }));
  const repo = must(await db.from("repositories").insert({ workspace_id: ws.id, installation_id: installationId,
    github_repo_id: installationId, full_name: `${slug}/app` }).select("id").single()) as { id: string };
  const pr = must(await db.from("pull_requests").insert({ workspace_id: ws.id, repository_id: repo.id, number: 42, title: prTitle,
    merged_at: new Date().toISOString(), html_url: `https://github.com/${slug}/app/pull/42` }).select("id").single()) as { id: string };
  must(await db.from("drafts").insert([
    { workspace_id: ws.id, pull_request_id: pr.id, audience: "customer", body_md: "You can now switch to **dark mode**." },
    { workspace_id: ws.id, pull_request_id: pr.id, audience: "engineer", body_md: "Adds a `theme` setting." },
  ]));
}

/** Add an existing user to a workspace with a role (service role, like an accepted invite). */
export async function addMember(slug: string, email: string, role: "viewer" | "editor") {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data: ws } = await db.from("workspaces").select("id").eq("slug", slug).single();
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  const user = data.users.find((u) => u.email === email);
  if (!ws || !user) throw new Error("workspace or user not found");
  const { error } = await db.from("memberships").insert({ workspace_id: ws.id, user_id: user.id, role });
  if (error) throw error;
}
