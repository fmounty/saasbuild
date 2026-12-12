import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const SECRET = "whsec_route_test";
const st = {
  ops: [] as { table: string; op: string; row?: unknown }[],
  seen: false, upsertError: null as null | { code: string }, selectError: null as null | { code: string },
  limitOk: true, limiterCalls: 0, buckets: [] as string[], ipLimitOk: true,
};
const result = (table: string) => (table === "webhook_deliveries"
  ? { data: st.seen ? { delivery_id: "x" } : null, error: null }
  : { data: [{ id: "repo-1", workspace_id: "ws-1" }], error: st.selectError });
function query(table: string) {
  const q = { eq: () => q, maybeSingle: async () => result(table), then: (ok: (v: unknown) => unknown) => Promise.resolve(result(table)).then(ok) };
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => query(table),
      insert: async (row: unknown) => { st.ops.push({ table, op: "insert", row }); return { error: null }; },
      upsert: async (row: unknown) => { st.ops.push({ table, op: "upsert", row }); return { error: st.upsertError }; },
    }),
  }),
}));
vi.mock("@/lib/security/ratelimit", () => ({
  limit: async (bucket: string) => {
    st.buckets.push(bucket);
    if (bucket === "webhook:ip") return { success: st.ipLimitOk, reset: Date.now() };
    st.limiterCalls++;
    return { success: st.limitOk, reset: Date.now() };
  },
}));
vi.mock("@/lib/security/request-context", () => ({ clientIp: async () => "140.82.115.1" }));
process.env.GITHUB_WEBHOOK_SECRET = SECRET;
const { POST } = await import("@/app/api/webhooks/github/route");

const pr = (over: Record<string, unknown> = {}) => JSON.stringify({
  action: "closed",
  pull_request: { number: 7, title: "Add dark mode", body: null, merged: true, merged_at: "2026-12-12T04:00:00Z",
    html_url: "https://github.com/acme/app/pull/7", user: { login: "dev" }, labels: [], ...over },
  repository: { id: 99, full_name: "acme/app" }, installation: { id: 4242 },
});
const sign = (b: string) => `sha256=${createHmac("sha256", SECRET).update(b).digest("hex")}`;
const call = (body: string, o: { sig?: string | null; event?: string; delivery?: string; length?: string } = {}) =>
  POST(new NextRequest("http://x/api/webhooks/github", { method: "POST", body, headers: {
    ...(o.sig === null ? {} : { "x-hub-signature-256": o.sig ?? sign(body) }),
    "x-github-event": o.event ?? "pull_request", "x-github-delivery": o.delivery ?? "1234-abcd-5678",
    ...(o.length ? { "content-length": o.length } : {}) } }));
const tables = () => st.ops.map((o) => `${o.table}:${o.op}`);

beforeEach(() => Object.assign(st, { ops: [], seen: false, upsertError: null, selectError: null, limitOk: true, limiterCalls: 0, buckets: [], ipLimitOk: true }));

describe("POST /api/webhooks/github", () => {
  it("per-IP limit applies before anything else, so unsigned floods are capped (SEC-10)", async () => {
    st.ipLimitOk = false;
    expect((await call(pr(), { sig: "sha256=junk" })).status).toBe(429);
    expect(st.buckets).toEqual(["webhook:ip"]);
  });
  it("a body over the cap is refused even without content-length (streamed)", async () => {
    const big = "x".repeat(1024 * 1024 + 1);
    const res = await POST(new NextRequest("http://x/api/webhooks/github", {
      method: "POST", headers: { "x-hub-signature-256": sign(big) },
      body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } }), duplex: "half",
    } as never));
    expect(res.status).toBe(413);
  });
  it("bad or missing signature → 401, before the shared limiter or the database (SEC-20)", async () => {
    expect((await call(pr(), { sig: "sha256=deadbeef" })).status).toBe(401);
    expect((await call(pr(), { sig: null })).status).toBe(401);
    expect(st.limiterCalls).toBe(0);
    expect(st.ops).toEqual([]);
  });
  it("records a merged PR, then marks the delivery processed (202)", async () => {
    expect((await call(pr())).status).toBe(202);
    expect(tables()).toEqual(["pull_requests:upsert", "webhook_deliveries:insert"]);
    expect(st.ops[0]!.row).toMatchObject({ workspace_id: "ws-1", repository_id: "repo-1", number: 7 });
  });
  it("a failed write returns 500 and does NOT mark the delivery, so it can be redelivered", async () => {
    st.upsertError = { code: "XX000" };
    expect((await call(pr())).status).toBe(500);
    expect(tables()).not.toContain("webhook_deliveries:insert");
  });
  it("a failed repository lookup returns 500 and does NOT mark the delivery", async () => {
    st.selectError = { code: "XX000" };
    expect((await call(pr())).status).toBe(500);
    expect(st.ops).toEqual([]);
  });
  it("already-processed deliveries are skipped (200)", async () => {
    st.seen = true;
    expect((await call(pr())).status).toBe(200);
    expect(st.ops).toEqual([]);
  });
  it("other events are acknowledged and marked, with no PR writes", async () => {
    expect((await call(pr(), { event: "issues" })).status).toBe(202);
    expect(tables()).toEqual(["webhook_deliveries:insert"]);
  });
  it("invalid merged_at is ignored as not-a-merged-PR (SEC-40)", async () => {
    expect((await call(pr({ merged_at: "yesterday" }))).status).toBe(202);
    expect(tables()).toEqual(["webhook_deliveries:insert"]);
  });
  it("413 when too large (declared or actual)", async () => {
    expect((await call(pr(), { length: String(2 * 1024 * 1024) })).status).toBe(413);
    const big = "x".repeat(1024 * 1024 + 1);
    expect((await call(big)).status).toBe(413);
  });
  it("429 when the signed-request limiter trips", async () => {
    st.limitOk = false;
    expect((await call(pr())).status).toBe(429);
    expect(st.ops).toEqual([]);
  });
  it("400 on a missing or malformed delivery id", async () => {
    expect((await call(pr(), { delivery: "" })).status).toBe(400);
    expect((await call(pr(), { delivery: "../../etc" })).status).toBe(400);
  });
  it("503 when the secret isn't configured", async () => {
    const old = process.env.GITHUB_WEBHOOK_SECRET;
    process.env.GITHUB_WEBHOOK_SECRET = "";
    expect((await call(pr())).status).toBe(503);
    process.env.GITHUB_WEBHOOK_SECRET = old;
  });
});
