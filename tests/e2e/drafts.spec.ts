import { test, expect } from "@playwright/test";
import { addMember, axe, enrolTotp, hasStack, ownClientIp, seedDrafts, signUpAndConfirm } from "./helpers";

/** Drafts review against a real local Supabase stack (CI only): edit → approve → discard, axe on every state (SEC-51). */
test.skip(!hasStack, "needs a local Supabase stack (SUPABASE_E2E=1, MAILPIT_URL)");
test.beforeEach(async ({ page }) => ownClientIp(page));

test("owner reviews drafts: edit, approve, discard (two-step); viewers read only; outsiders get a 404", async ({ page, browser, baseURL }, info) => {
  test.skip(info.project.name !== "chromium", "runs once");
  test.setTimeout(180_000);
  const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const slug = `drafts-${run}`;

  await signUpAndConfirm(page, baseURL!, `drafts-${run}@example.com`, `copper lantern fjord ${run}`);
  await page.getByLabel("Workspace name").fill(`Drafts ${run}`);
  await page.getByLabel("Address").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await enrolTotp(page);
  await page.getByLabel("I've saved these codes somewhere safe.").check();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/w/${slug}$`));

  // Empty state first
  await page.getByRole("link", { name: "Review drafts" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Drafts" })).toBeVisible();
  await expect(page.getByText("No drafts are waiting.")).toBeVisible();
  await axe(page, "/app/w/[slug]/drafts (empty)");

  // The drafting worker would create these; seed them like it does
  await seedDrafts(slug, "Add dark mode");
  await page.reload();
  const pending = page.getByRole("list", { name: "Drafts waiting for review" });
  await expect(pending.getByRole("listitem")).toHaveCount(2);
  await axe(page, "/app/w/[slug]/drafts (pending)");

  // Edit the customer draft
  const customer = pending.getByRole("listitem").filter({ hasText: "For customers" });
  await customer.getByRole("button", { name: "Edit" }).click();
  await expect(customer.getByLabel(/Draft text for/)).toBeFocused(); // A11Y-05: focus follows the action
  await customer.getByLabel(/Draft text for/).fill("Dark mode is here. Switch it on in **Settings**.");
  await axe(page, "/app/w/[slug]/drafts (editing)");
  await customer.getByRole("button", { name: "Save changes" }).click();
  await expect(customer.getByRole("status")).toHaveText("Draft saved.");
  await expect(customer.getByText("Dark mode is here.")).toBeVisible();
  await expect(customer.getByRole("button", { name: "Edit" })).toBeFocused();

  // Approve it → moves to Approved, frozen
  await customer.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("heading", { name: /Waiting for review/ })).toBeFocused();
  await expect(page.locator("#drafts-status")).toHaveText(/Draft approved/);
  const approved = page.getByRole("list", { name: "Approved drafts" });
  await expect(approved.getByText("Dark mode is here.")).toBeVisible();
  await expect(approved.getByRole("button")).toHaveCount(0);

  // Discard the engineer draft: needs a second, explicit click
  const engineer = page.getByRole("list", { name: "Drafts waiting for review" }).getByRole("listitem");
  await engineer.getByRole("button", { name: "Discard" }).click();
  await expect(engineer.getByRole("button", { name: "Yes, discard it" })).toBeFocused();
  await engineer.getByRole("button", { name: "Keep it" }).click();
  await expect(engineer.getByRole("button", { name: "Discard" })).toBeFocused();
  await engineer.getByRole("button", { name: "Discard" }).click();
  await engineer.getByRole("button", { name: "Yes, discard it" }).click();
  await expect(page.getByText("No drafts are waiting.")).toBeVisible();
  await expect(page.getByText("1 discarded draft hidden.")).toBeVisible();
  await axe(page, "/app/w/[slug]/drafts (after review)");

  // A second user: 404 while not a member, read-only once added as a viewer (SEC-34, SEC-51)
  await seedDrafts(slug, "Faster sync"); // pending drafts for the viewer to read (each call uses its own repo)
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await ownClientIp(p2);
  const viewerEmail = `viewer-${run}@example.com`;
  await signUpAndConfirm(p2, baseURL!, viewerEmail, `quartz meadow lantern ${run}`);
  expect((await p2.goto(`/app/w/${slug}/drafts`))?.status()).toBe(404);
  await addMember(slug, viewerEmail, "viewer");
  await p2.goto(`/app/w/${slug}/drafts`);
  await expect(p2.getByText("You can read drafts. Editors and owners approve them.")).toBeVisible();
  await expect(p2.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(p2.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await axe(p2, "/app/w/[slug]/drafts (viewer)");
  await other.close();
});
