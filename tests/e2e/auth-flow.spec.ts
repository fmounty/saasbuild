import { test, expect } from "@playwright/test";
import {
  axe, freshTotp, generateSync, hasStack, latestEmail, linkFrom, makePlatformAdmin, ownClientIp, signIn, signOut,
} from "./helpers";

/**
 * Full account journey against a REAL local Supabase stack (CI: `supabase start`), with emails read
 * from Mailpit. Proves LOG-01/13/20/23/30/32/35/41/43/44 end to end. Skipped when no stack is running.
 */
test.skip(!hasStack, "needs a local Supabase stack (SUPABASE_E2E=1, MAILPIT_URL)");
test.beforeEach(async ({ page }) => ownClientIp(page));

test("sign up → confirm → 2FA → sign in with 2FA → recovery code → password reset", async ({ page, context, baseURL }, info) => {
  test.skip(info.project.name !== "chromium", "runs once");
  test.setTimeout(360_000);
  const email = `journey-${Date.now()}@example.com`;
  const password = `violet tram oyster ${Math.random().toString(36).slice(2, 8)}`;
  const newPassword = `amber kettle meadow ${Math.random().toString(36).slice(2, 8)}`;

  // 1. Sign up (LOG §3)
  await page.goto("/signup");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password (required)", { exact: true }).fill(password);
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

  // 2. Confirm via the emailed link: needs a button press (LOG-41)
  await page.goto(linkFrom(await latestEmail(email, /Confirm your Mergeletter email/), baseURL!));
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await axe(page, "/app");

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
  await axe(page, "security (2FA off)");
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  await expect(page.getByRole("heading", { name: "Scan this QR code" })).toBeVisible();
  await axe(page, "security (enrolling)");
  const secret = (await page.locator("code").first().innerText()).trim();
  await page.getByLabel("6-digit code").fill(generateSync({ secret }));
  await page.getByRole("button", { name: "Turn on two-factor authentication" }).click();
  const codeItems = page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
  await expect(page.getByRole("heading", { name: "Save your recovery codes" }).or(page.locator("form [role=alert]"))).toBeVisible();
  await expect(page.locator("form [role=alert]"), "enrolment error").toHaveCount(0);
  await expect(codeItems).toHaveCount(10);
  await axe(page, "security (recovery codes)");
  const codes = await codeItems.allInnerTexts();
  await page.getByLabel("I've saved these codes somewhere safe.").check();
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page.getByText("10 of 10 recovery codes left")).toBeVisible();

  // Platform admin (SEC-31): role lives in the DB; owners/admins can't drop their last factor (LOG-31)
  await makePlatformAdmin(email);
  await page.goto("/app/settings/security");
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "must keep two-factor" })).toBeVisible();
  await signOut(page);

  // 4. Password alone is not enough any more (LOG-23)
  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/login\/mfa/);
  await axe(page, "/login/mfa");
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login\/mfa/); // aal1 can't reach the app
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\/mfa/); // admin needs aal2 (SEC-31)
  await page.getByLabel("Authentication code").fill(await freshTotp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
  await axe(page, "/admin");
  await signOut(page);

  // 5. Lost phone: a recovery code gets you in and forces a new authenticator (LOG-35)
  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/login\/mfa/);
  await page.getByRole("button", { name: /Use a recovery code/ }).click();
  await page.getByLabel("Recovery code").fill("AAAA-BBBB-CCCC"); // wrong code first
  await page.getByRole("button", { name: "Use recovery code" }).click();
  await expect(page.locator("#recovery-form").getByRole("alert")).toContainText("wrong or has already been used");
  await axe(page, "/login/mfa (recovery error)");
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login\/mfa/); // still aal1 after a failed attempt
  await page.getByRole("button", { name: /Use a recovery code/ }).click();
  await page.getByLabel("Recovery code").fill(codes[0]!.toLowerCase().replaceAll("-", " ")); // forgiving input
  await page.getByRole("button", { name: "Use recovery code" }).click();
  await expect(page).toHaveURL(/\/app\/settings\/security\?reenrol=1/);
  await expect(page.getByText("Two-factor authentication is")).toContainText("off");

  // LOG-31: an admin with no 2FA can't use anything else until they set it up again
  await page.goto("/app");
  await expect(page).toHaveURL(/\/app\/settings\/security\?next=%2Fapp/);
  await expect(page.getByRole("alert").filter({ hasText: "need two-factor authentication" })).toBeVisible();
  await axe(page, "security (2FA required)");
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  const secret2 = (await page.locator("code").first().innerText()).trim();
  await page.getByLabel("6-digit code").fill(generateSync({ secret: secret2 }));
  await page.getByRole("button", { name: "Turn on two-factor authentication" }).click();
  await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  await page.getByLabel("I've saved these codes somewhere safe.").check();
  await page.getByRole("link", { name: "Continue" }).click(); // back to where they were going
  await expect(page).toHaveURL(/\/app$/);
  await signOut(page);

  // 6. Password reset by email (LOG-40…44)
  const before = Date.now();
  await page.goto("/reset");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If");
  await page.goto(linkFrom(await latestEmail(email, /Reset your Mergeletter password/, before - 1000), baseURL!));
  await page.getByRole("button", { name: "Continue" }).click();
  // LOG-43: the reset link alone isn't enough when 2FA is on
  await expect(page).toHaveURL(/\/login\/mfa\?next=%2Freset%2Fupdate/);
  await page.getByLabel("Authentication code").fill(await freshTotp(secret2));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/reset\/update/);
  await axe(page, "/reset/update");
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
  await expect(page).toHaveURL(/\/login\/mfa/);
  await page.getByLabel("Authentication code").fill(await freshTotp(secret2));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/app$/);
});
