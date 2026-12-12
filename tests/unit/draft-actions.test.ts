import { beforeEach, describe, expect, it, vi } from "vitest";

/** Draft review actions (SEC-51): order of checks, editor-only, silent RLS no-ops surfaced, RPC error mapping. */
const DRAFT = "5b0e5d1c-9a3e-4c7b-8f00-000000000001";
const st = {
  limitOk: true,
  wsLimitOk: true,
  draft: { id: DRAFT, workspace_id: "ws-1", status: "draft" } as null | { id: string; workspace_id: string; status: string },
  role: "editor" as "viewer" | "editor" | "owner",
  updatedRows: [{ id: DRAFT }] as { id: string }[],
  rpcError: null as null | { code: string; message: string },
  calls: [] as string[],
};

class AuthzError extends Error { constructor(public code: string) { super(code); } }
vi.mock("@/lib/auth/roles", () => ({ AuthzError }));
const supabase = {
  from: () => {
    const q = {
      select: () => q, eq: () => q,
      maybeSingle: async () => { st.calls.push("load"); return { data: st.draft, error: null }; },
      update: () => { st.calls.push("update"); return { eq: () => ({ select: async () => ({ data: st.updatedRows, error: null }) }) }; },
    };
    return q;
  },
  rpc: async (name: string) => { st.calls.push(`rpc:${name}`); return { error: st.rpcError }; },
};
vi.mock("@/lib/auth/guards", () => ({
  requireUser: async () => ({ userId: "u1", supabase }),
  requireMembership: async (ws: string, role: string) => {
    st.calls.push(`membership:${ws}:${role}`);
    if (st.role === "viewer") throw new AuthzError("forbidden");
    return { role: st.role };
  },
}));
vi.mock("@/lib/security/ratelimit", () => ({
  limit: async (bucket: string, key: string) => {
    st.calls.push(`limit:${bucket}:${key}`);
    return { success: bucket === "app:workspace" ? st.wsLimitOk : st.limitOk, reset: Date.now() + 1000 };
  },
  retryAfterSeconds: () => 1,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { saveDraft, approveDraft, discardDraft } = await import("@/app/app/w/[slug]/drafts/actions");

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const idle = { status: "idle" } as const;

beforeEach(() => Object.assign(st, {
  limitOk: true, wsLimitOk: true, draft: { id: DRAFT, workspace_id: "ws-1", status: "draft" }, role: "editor",
  updatedRows: [{ id: DRAFT }], rpcError: null, calls: [],
}));

describe("saveDraft", () => {
  it("saves for an editor: validate → limit → load (RLS) → membership → update", async () => {
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "Dark mode is here." }))).toEqual({ status: "ok", message: "Draft saved." });
    // the workspace id comes from the RLS-loaded row, never from the request; the role required is editor
    expect(st.calls).toEqual(["limit:app:user:u1", "load", "membership:ws-1:editor", "limit:app:workspace:ws-1", "update"]);
  });
  it("rejects empty, too-long or badly-addressed input before touching anything", async () => {
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "   " }))).toMatchObject({ status: "error", field: "body" });
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "x".repeat(10_001) }))).toMatchObject({ status: "error" });
    expect(await saveDraft(idle, fd({ draftId: "not-a-uuid", body: "x" }))).toMatchObject({ status: "error" });
    expect(st.calls).toEqual([]);
  });
  it("viewers can't edit", async () => {
    st.role = "viewer";
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "x" }))).toMatchObject({ status: "error", message: expect.stringMatching(/editors and owners/) });
    expect(st.calls).not.toContain("update");
  });
  it("a draft the user can't see (RLS) looks the same as one that doesn't exist", async () => {
    st.draft = null;
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "x" }))).toMatchObject({ message: expect.stringMatching(/doesn't exist or you can't see it/) });
    expect(st.calls.some((c) => c.startsWith("membership"))).toBe(false);
  });
  it("approved drafts are frozen", async () => {
    st.draft = { id: DRAFT, workspace_id: "ws-1", status: "approved" };
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "x" }))).toMatchObject({ status: "error", message: expect.stringMatching(/already been approved/) });
  });
  it("a silent 0-row update (e.g. approved a moment ago) is reported, never shown as 'Saved' (SEC-48)", async () => {
    st.updatedRows = [];
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "x" }))).toMatchObject({ status: "error", message: expect.stringMatching(/weren't saved/) });
  });
  it("rate-limited (SEC-16)", async () => {
    st.limitOk = false;
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "x" }))).toMatchObject({ status: "busy" });
    expect(st.calls).toEqual(["limit:app:user:u1"]);
  });
  it("per-workspace limit (SEC-16, 600/min) stops the write", async () => {
    st.wsLimitOk = false;
    expect(await saveDraft(idle, fd({ draftId: DRAFT, body: "x" }))).toMatchObject({ status: "busy" });
    expect(st.calls).not.toContain("update");
  });
});

describe("approveDraft / discardDraft", () => {
  it("approve calls the audited RPC", async () => {
    expect(await approveDraft(idle, fd({ draftId: DRAFT }))).toEqual({ status: "ok", message: "Draft approved." });
    expect(st.calls).toContain("rpc:approve_draft");
  });
  it("discard calls the audited RPC", async () => {
    expect(await discardDraft(idle, fd({ draftId: DRAFT }))).toEqual({ status: "ok", message: "Draft discarded." });
    expect(st.calls).toContain("rpc:discard_draft");
  });
  it("viewers can't approve, and the RPC is never called", async () => {
    st.role = "viewer";
    expect(await approveDraft(idle, fd({ draftId: DRAFT }))).toMatchObject({ status: "error" });
    expect(st.calls).not.toContain("rpc:approve_draft");
  });
  it.each([
    [{ code: "42501", message: "mfa required" }, /two-factor/],
    [{ code: "42501", message: "not allowed" }, /can't be changed any more/],
    [{ code: "XX000", message: "boom" }, /went wrong/],
  ])("maps RPC error %j", async (err, msg) => {
    st.rpcError = err;
    expect(await approveDraft(idle, fd({ draftId: DRAFT }))).toMatchObject({ status: "error", message: expect.stringMatching(msg) });
  });
  it("rejects a malformed id without any lookups", async () => {
    expect(await discardDraft(idle, fd({ draftId: "1; drop table drafts" }))).toMatchObject({ status: "error" });
    expect(st.calls).toEqual([]);
  });
});
