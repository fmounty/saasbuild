import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const PAGES = [
  "/", "/signup", "/login", "/reset", "/auth/confirm?token_hash=abcdefghijkl&type=email",
  "/privacy", "/terms", "/cookies", "/refunds", "/accessibility",
];

for (const path of PAGES) {
  test(`${path}: strict CSP with a per-request nonce, and no CSP violations (SEC-43)`, async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
    });
    const res = await page.goto(path);
    const csp = res!.headers()["content-security-policy"]!;
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("frame-ancestors 'none'");

    const nonce = csp.match(/'nonce-([^']+)'/)![1];
    const second = await page.request.get(path);
    expect(second.headers()["content-security-policy"]).not.toContain(nonce); // fresh per request

    // Not "networkidle": third-party widgets (Turnstile) keep polling forever.
    await page.waitForLoadState("load");
    await page.waitForTimeout(750);
    expect(violations).toEqual([]);
  });

  test(`${path}: security headers (SEC-44)`, async ({ request }) => {
    const h = (await request.get(path)).headers();
    expect(h["strict-transport-security"]).toContain("max-age=63072000");
    expect(h["x-content-type-options"]).toBe("nosniff");
    // LOG-41: pages that can carry a one-time token in the URL send no referrer at all
    expect(h["referrer-policy"]).toBe(path.startsWith("/auth/confirm") ? "no-referrer" : "strict-origin-when-cross-origin");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test(`${path}: no serious accessibility violations (WCAG 2.2 AA)`, async ({ page }) => {
    await page.goto(path);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const serious = results.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
    expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}

test("/app redirects signed-out users to /login (UX layer; real check is server-side)", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp/);
});

test("auth pages are not cached (LOG-08)", async ({ request }) => {
  expect((await request.get("/signup")).headers()["cache-control"]).toContain("no-store");
});

test("no tokens in localStorage or sessionStorage (LOG-01)", async ({ page }) => {
  await page.goto("/signup");
  const stored = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ].filter((k) => /sb-|token|session|auth/i.test(k)));
  expect(stored).toEqual([]);
});

test.describe("sign-up form", () => {
  test("keyboard only: skip link, then fields in order", async ({ page }) => {
    await page.goto("/signup");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Work email")).toBeFocused();
  });

  test("live password checklist reflects the shared policy (LOG-12)", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Password (required)", { exact: true }).fill("short");
    await expect(page.getByText("At least 12 characters (not met yet)")).toBeVisible();
    await page.getByLabel("Password (required)", { exact: true }).fill("violet tram oyster lantern");
    await expect(page.getByText("At least 12 characters (met)")).toBeVisible();
    await expect(page.getByText("Hard to guess (met)")).toBeVisible();
  });

  test("the server rejects a weak password even if the browser check is bypassed", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Work email").fill("dev@example.com");
    await page.getByLabel("Password (required)", { exact: true }).fill("password123456");
    await page.getByLabel(/I agree to the/).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText(/Password/);
  });

  test("terms must be accepted; the error is announced", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Work email").fill("dev@example.com");
    await page.getByLabel("Password (required)", { exact: true }).fill("violet tram oyster lantern");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText("agree to the Terms");
  });

  test("marketing opt-in is never pre-ticked (COMPLIANCE §4)", async ({ page }) => {
    await page.goto("/signup");
    await expect(page.getByLabel(/product news/)).not.toBeChecked();
  });
});
