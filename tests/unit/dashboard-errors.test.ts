import { describe, expect, it, vi } from "vitest";

/** SEC-48: a failed memberships query must surface as an error, never as "you have no workspaces". */
const state = { error: null as null | { code: string } };
const chain = { select: () => chain, eq: () => chain, order: () => chain, returns: async () => ({ data: state.error ? null : [], error: state.error }) };
vi.mock("@/lib/auth/page-guards", () => ({
  requirePageUser: async () => ({ userId: "u1", email: "u@example.test", supabase: { from: () => chain } }),
}));
vi.mock("@/app/app/workspaces/CreateWorkspaceForm", () => ({ CreateWorkspaceForm: () => null, default: () => null }));
const { default: AppHome } = await import("@/app/app/page");

describe("dashboard (app/app/page.tsx)", () => {
  it("throws (error boundary) when the memberships query fails", async () => {
    state.error = { code: "XX000" };
    await expect(AppHome({ searchParams: Promise.resolve({}) })).rejects.toThrow("Couldn't load workspaces");
  });
  it("renders the empty state when the query succeeds with no rows", async () => {
    state.error = null;
    await expect(AppHome({ searchParams: Promise.resolve({}) })).resolves.toBeTruthy();
  });
});
