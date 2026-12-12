import { test, expect, type Page } from "@playwright/test";
import { generateSync } from "otplib";

/**
 * Full account journey against a REAL local Supabase stack (CI: `supabase start`), with emails read
 * from Mailpit. Proves LOG-01/13/20/23/30/32/35/41/43/44 end to end. Skipped when no stack is running.
 */
const MAILPIT = process.env.MAILPIT_URL;
test.skip(!process.env.SUPABASE_E2E || !MAILPIT, "needs a local Supabase stack (SUPABASE_E2E=1, MAILPIT_URL)");

async function latestEmail(to: string, subject: RegExp, after = 0): Promise<string> {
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
function linkFrom(html: string, baseURL: string): string {
  const href = html.match(/href="([^"]*\/auth\/confirm\?[^"]+)"/)?.[1];
  if (!href) throw new Error("no confirm link in email");
  const u = new URL(href.replaceAll("&amp;", "&"));
  return `${baseURL}${u.pathname}${u.search}`;
}

async function freshTotp(secret: string): Promise<string> {
  // Wait for the next 30-second window so a code is never reused.
  const msIntoWindow = Date.now() % 30_000;
  await new Promise((r) => setTimeout(r, 30_000 - msIntoWindow + 1_000));
  return generateSync({ secret });
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

test("sign up → confirm → 2FA → sign in with 2FA → recovery code → password reset", async ({ page, context, baseURL }, info) => {
  test.skip(info.project.name !== "chromium", "runs once");
  test.setTimeout(240_000);
  const email = `journey-${Date.now()}@example.com`;
  const password = `violet tram oyster ${Math.random().toString(36).slice(2, 8)}`;
  const newPassword = `amber kettle meadow ${Math.random().toString(36).slice(2, 8)}`;

  // 1. Sign up (LOG §3)
  await page.goto("/signup");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

  // 2. Confirm via the emailed link: needs a button press (LOG-41)
  await page.goto(linkFrom(await latestEmail(email, /Confirm your Mergeletter email/), baseURL!));
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page).toHaveURL(/\/app$/);

  // Session cookies are HttpOnly + SameSite=Lax, and nothing is in web storage (LOG-01)
  const authCookies = (await context.cookies()).filter((c) => c.name.startsWith("sb-"));
  expect(authCookies.length).toBeGreaterThan(0);
  for (const c of authCookies) {
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe("Lax");
  }
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);

  // 3. Turn on 2FA and get recovery codes (LOG-30/32)
  await page.goto("/app/settings/security");
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  const secret = (await page.locator("code").first().innerText()).trim();
  await page.getByLabel("6-digit code").fill(generateSync({ secret }));
  await page.getByRole("button", { name: "Turn on two-factor authentication" }).click();
  const codes = await page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem").allInnerTexts();
  expect(codes).toHaveLength(10);
  await page.getByLabel("I've saved these codes somewhere safe.").check();
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page.getByText("10 of 10 recovery codes left")).toBeVisible();
  await signOut(page);

  // 4. Password alone is not enough any more (LOG-23)
  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/login\/mfa/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login\/mfa/); // aal1 can't reach the app
  await page.getByLabel("Authentication code").fill(await freshTotp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await signOut(page);

  // 5. Lost phone: a recovery code gets you in and forces a new authenticator (LOG-35)
  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/login\/mfa/);
  await page.getByRole("button", { name: /Use a recovery code/ }).click();
  await page.getByLabel("Recovery code").fill(codes[0]!.toLowerCase().replaceAll("-", " ")); // forgiving input
  await page.getByRole("button", { name: "Use recovery code" }).click();
  await expect(page).toHaveURL(/\/app\/settings\/security\?reenrol=1/);
  await expect(page.getByText("Two-factor authentication is")).toContainText("off");
  await signOut(page);

  // 6. Password reset by email (LOG-40…44)
  const before = Date.now();
  await page.goto("/reset");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If");
  await page.goto(linkFrom(await latestEmail(email, /Reset your Mergeletter password/, before - 1000), baseURL!));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/reset\/update/);
  await page.getByLabel("New password").fill("password123456"); // weak → refused by the server policy
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Password");
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/app\?password=updated/);
  await signOut(page);

  // 7. Old password is dead, new one works
  await signIn(page, email, password);
  await expect(page.locator("form").getByRole("alert")).toHaveText("Email or password is incorrect.");
  await signIn(page, email, newPassword);
  await expect(page).toHaveURL(/\/app$/);
});
