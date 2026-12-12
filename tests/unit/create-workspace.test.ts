import { beforeEach, describe, expect, it, vi } from "vitest";

/** createWorkspace: validation before limiting, its own limiter bucket, error mapping, redirect (SEC-16/30, LOG-31). */
const s = { limitOk: true, rpcError: null as null | { code?: string; message?: string }, buckets: [] as string[], rpcCalls: 0 };
vi.mock("@/lib/auth/guards", () => ({
  requireUser: async () => ({
    userId: "user-1",
    supabase: { rpc: async () => { s.rpcCalls++; return { data: "ws-1", error: s.rpcError }; } },
  }),
}));
vi.mock("@/lib/security/ratelimit", () => ({
  limit: async (bucket: string) => { s.buckets.push(bucket); return { success: s.limitOk, reset: Date.now() + 60_000 }; },
  retryAfterSeconds: () => 60,
}));
const redirect = vi.fn((url: string) => { throw new Error(`REDIRECT ${url}`); });
vi.mock("next/navigation", () => ({ redirect: (u: string) => redirect(u) }));
const { createWorkspace } = await import("@/app/app/workspaces/actions");

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const run = (o: Record<string, string>) => createWorkspace({ status: "idle" } as never, form(o));

beforeEach(() => Object.assign(s, { limitOk: true, rpcError: null, buckets: [], rpcCalls: 0 }));

describe("createWorkspace", () => {
  it("creates and redirects to the new workspace", async () => {
    await expect(run({ name: "Acme", slug: "Acme-Ltd" })).rejects.toThrow("REDIRECT /app/w/acme-ltd");
    expect(s.buckets).toEqual(["workspace:create"]);
  });
  it("never uses the sensitive:user bucket that 2FA enrolment relies on", async () => {
    await expect(run({ name: "Acme", slug: "acme" })).rejects.toThrow();
    expect(s.buckets).not.toContain("sensitive:user");
  });
  it("invalid input is rejected before the limiter is touched", async () => {
    expect(await run({ name: "", slug: "acme" })).toMatchObject({ status: "error" });
    expect(await run({ name: "Acme", slug: "a" })).toMatchObject({ status: "error", field: "slug" });
    expect(await run({ name: "Acme", slug: "privacy" })).toMatchObject({ status: "error", field: "slug" });
    expect(s.buckets).toEqual([]);
    expect(s.rpcCalls).toBe(0);
  });
  it("rate-limited attempts don't reach the database", async () => {
    s.limitOk = false;
    expect(await run({ name: "Acme", slug: "acme" })).toMatchObject({ status: "busy" });
    expect(s.rpcCalls).toBe(0);
  });
  it.each([
    [{ code: "23505" }, /already taken/],
    [{ code: "23514", message: 'violates check constraint "workspaces_slug_not_reserved"' }, /reserved/],
    [{ code: "23514", message: 'violates check constraint "workspaces_slug_check"' }, /lowercase letters/],
    [{ code: "P0001", message: "workspace limit reached" }, /up to 5/],
    [{ code: "XX000", message: "boom" }, /try again/],
  ])("maps database error %j", async (err, msg) => {
    s.rpcError = err;
    const out = await run({ name: "Acme", slug: "acme" });
    expect(out.status).toBe("error");
    expect(JSON.stringify(out)).toMatch(msg);
  });
});
