import { test, expect } from "@playwright/test";

// Behaviour that doesn't need a live Supabase. The full sign-up → 2FA → recovery → reset journey
// runs against a real local Supabase stack in CI (auth-flow.spec.ts).

test.describe("protected pages (SEC-30/31)", () => {
  for (const path of ["/app", "/app/settings/security", "/admin", "/reset/update", "/login/mfa"]) {
    test(`${path} sends signed-out visitors to sign in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    });
  }
});

test("login ignores an off-site `next` (open-redirect protection)", async ({ page }) => {
  await page.goto("/login?next=//evil.example");
  await expect(page.locator('input[name="next"]')).toHaveValue("/app");
});

test("login tabs: arrow keys move between methods, the highlight follows (interaction #2)", async ({ page }) => {
  await page.goto("/login");
  const pw = page.getByRole("tab", { name: "Password" });
  await pw.focus();
  await page.keyboard.press("ArrowRight");
  const code = page.getByRole("tab", { name: "Email me a code" });
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await expect(page.getByRole("tabpanel").getByRole("button", { name: "Email me a code" })).toBeVisible();
});

test("failed sign-in shows one generic message (LOG-21)", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(`nobody-${Date.now()}@example.com`);
  await page.locator('input[name="password"]').fill("whatever-password-here");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Email or password is incorrect.");
});

test("the 6th sign-in attempt for one email is rate-limited (SEC-11)", async ({ page }) => {
  const email = `limited-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  await page.goto("/login");
  for (let i = 0; i < 6; i++) {
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(`wrong-password-${i}`);
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/login")),
      page.getByRole("button", { name: "Sign in" }).click(),
    ]);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  }
  await expect(page.locator("form").getByRole("alert")).toContainText("Too many attempts");
});

test("password reset request gives the same answer for any email (LOG-40)", async ({ page }) => {
  await page.goto("/reset");
  const email = `maybe-${Date.now()}@example.com`;
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText(`If ${email} has an account`);
});

test("email links need a button press, so link scanners can't use the token (LOG-41)", async ({ page }) => {
  const res = await page.goto("/auth/confirm?token_hash=abcdefghijkl&type=recovery");
  expect(res!.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/confirm/); // nothing happened on GET
});

test("a bad email link ends on sign-in with a clear message", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=abcdefghijkl&type=email");
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page).toHaveURL(/\/login\?error=link/);
  await expect(page.getByRole("alert").filter({ hasText: "invalid or has expired" })).toBeVisible();
});

test("legal pages render the drafts with a visible 'not yet in force' note", async ({ page }) => {
  for (const [path, heading] of [["/privacy", "Privacy Policy"], ["/terms", "Terms of Service"], ["/refunds", "Refund Policy"]]) {
    await page.goto(path!);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(heading!);
    await expect(page.getByRole("note")).toContainText("not yet in force");
  }
});
