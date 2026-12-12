import { test, expect } from "@playwright/test";
import { axe, enrolTotp, hasStack, ownClientIp, signUpAndConfirm } from "./helpers";

/**
 * Workspaces against a real local Supabase stack (CI only):
 * create → owner is sent to set up 2FA (LOG-31) → back to the workspace; a second user can't see it (SEC-33/34).
 */
test.skip(!hasStack, "needs a local Supabase stack (SUPABASE_E2E=1, MAILPIT_URL)");
test.beforeEach(async ({ page }) => ownClientIp(page));

test("create a workspace → forced 2FA for the new owner → other users get a 404", async ({ page, browser, baseURL }, info) => {
  test.skip(info.project.name !== "chromium", "runs once");
  test.setTimeout(180_000);
  const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const name = `Acme ${run}`;
  const slug = `acme-${run}`;

  // Owner signs up; empty state is accessible
  await signUpAndConfirm(page, baseURL!, `owner-${run}@example.com`, `violet tram oyster ${run}`);
  await expect(page.getByText("You don't have a workspace yet")).toBeVisible();
  await axe(page, "/app (no workspaces)");

  // Address is suggested from the name
  await page.getByLabel("Workspace name").fill(name);
  await expect(page.getByLabel("Address")).toHaveValue(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();

  // New owner has no 2FA → Security page first, then straight back to the workspace
  await expect(page).toHaveURL(new RegExp(`/app/settings/security\\?next=%2Fapp%2Fw%2F${slug}`));
  await expect(page.getByRole("alert").filter({ hasText: "need two-factor authentication" })).toBeVisible();
  await enrolTotp(page);
  await page.getByLabel("I've saved these codes somewhere safe.").check();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/w/${slug}$`));
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText("owner")).toBeVisible();
  await axe(page, "/app/w/[slug]");

  // Dashboard lists it
  await page.goto("/app");
  await expect(page.getByRole("list", { name: "Workspaces" }).getByRole("link", { name: new RegExp(name) })).toBeVisible();

  // A second user can't see it, can't guess it, and can't take the same address
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await ownClientIp(p2);
  await signUpAndConfirm(p2, baseURL!, `other-${run}@example.com`, `amber kettle meadow ${run}`);
  const res = await p2.goto(`/app/w/${slug}`);
  expect(res?.status()).toBe(404);
  await p2.goto("/app");
  await expect(p2.getByText("You don't have a workspace yet")).toBeVisible();
  await p2.getByLabel("Workspace name").fill("Copycat");
  await p2.getByLabel("Address").fill(slug);
  await p2.getByRole("button", { name: "Create workspace" }).click();
  await expect(p2.locator("form").getByRole("alert")).toContainText("already taken");
  await other.close();
});
