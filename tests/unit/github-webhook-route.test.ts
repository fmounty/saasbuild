import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const SECRET = "whsec_route_test";
const ops: { table: string; op: string; row?: unknown }[] = [];
let dupe = false;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      insert: async (row: unknown) => { ops.push({ table, op: "insert", row }); return { error: dupe ? { code: "23505" } : null }; },
      upsert: async (row: unknown) => { ops.push({ table, op: "upsert", row }); return { error: null }; },
      select: () => ({ eq: () => ({ eq: () => ({ eq: async () => ({ data: [{ id: "repo-1", workspace_id: "ws-1" }] }) }) }) }),
    }),
  }),
}));
process.env.GITHUB_WEBHOOK_SECRET = SECRET;
const { POST } = await import("@/app/api/webhooks/github/route");

const payload = JSON.stringify({
  action: "closed",
  pull_request: { number: 7, title: "Add dark mode", body: null, merged: true, merged_at: "2026-12-12T04:00:00Z",
    html_url: "https://github.com/acme/app/pull/7", user: { login: "dev" }, labels: [] },
  repository: { id: 99, full_name: "acme/app" }, installation: { id: 4242 },
});
const call = (body: string, sig: string | null, event = "pull_request", delivery = "1234-abcd-5678") =>
  POST(new NextRequest("http://x/api/webhooks/github", { method: "POST", body, headers: {
    ...(sig ? { "x-hub-signature-256": sig } : {}), "x-github-event": event, "x-github-delivery": delivery } }));
const sign = (b: string) => `sha256=${createHmac("sha256", SECRET).update(b).digest("hex")}`;

beforeEach(() => { ops.length = 0; dupe = false; });

describe("POST /api/webhooks/github", () => {
  it("rejects a bad signature before touching the database (401)", async () => {
    expect((await call(payload, "sha256=deadbeef")).status).toBe(401);
    expect((await call(payload, null)).status).toBe(401);
    expect(ops).toEqual([]);
  });
  it("records a merged PR for each workspace that enabled the repo (202)", async () => {
    const r = await call(payload, sign(payload));
    expect(r.status).toBe(202);
    expect(ops.map((o) => `${o.table}:${o.op}`)).toEqual(["webhook_deliveries:insert", "pull_requests:upsert"]);
    expect(ops[1]!.row).toMatchObject({ workspace_id: "ws-1", repository_id: "repo-1", number: 7, title: "Add dark mode" });
  });
  it("processes each delivery once (GitHub retries)", async () => {
    dupe = true;
    const r = await call(payload, sign(payload));
    expect(r.status).toBe(200);
    expect(ops.filter((o) => o.op === "upsert")).toEqual([]);
  });
  it("ignores other events after recording the delivery", async () => {
    const r = await call(payload, sign(payload), "issues");
    expect(r.status).toBe(202);
    expect(ops.filter((o) => o.op === "upsert")).toEqual([]);
  });
});
