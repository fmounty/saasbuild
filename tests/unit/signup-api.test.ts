import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** /api/auth/signup: SEC-45 origin check, JSON only, status mapping, no-store, production gate. */
const core = vi.fn();
vi.mock("@/lib/auth/signup", () => ({ signUpCore: (...a: unknown[]) => core(...a) }));
const envState = { APP_ENV: "local", APP_ORIGIN: "http://localhost:3000" };
vi.mock("@/lib/env", () => ({ env: () => envState }));
const { POST } = await import("@/app/api/auth/signup/route");

const req = (body: string, headers: Record<string, string> = { "content-type": "application/json" }) =>
  new NextRequest("http://localhost:3000/api/auth/signup", { method: "POST", body, headers });

beforeEach(() => {
  core.mockReset();
  Object.assign(envState, { APP_ENV: "local" });
  delete process.env.ENABLE_SIGNUP_API;
});

describe("POST /api/auth/signup", () => {
  it("refuses cross-site browser requests (403)", async () => {
    const r = await POST(req("{}", { "content-type": "application/json", origin: "https://evil.example" }));
    expect(r.status).toBe(403);
    expect(core).not.toHaveBeenCalled();
  });
  it("accepts same-origin requests", async () => {
    core.mockResolvedValue({ status: "sent" });
    const r = await POST(req('{"email":"a@b.co"}', { "content-type": "application/json", origin: "http://localhost:3000" }));
    expect(r.status).toBe(200);
  });
  it("requires JSON (415) and valid JSON objects (400)", async () => {
    expect((await POST(req("email=a", { "content-type": "application/x-www-form-urlencoded" }))).status).toBe(415);
    expect((await POST(req("{not json"))).status).toBe(400);
    expect((await POST(req("[1,2]"))).status).toBe(400);
  });
  it("maps results: sent → 200, error → 400, busy → 429 with Retry-After", async () => {
    core.mockResolvedValueOnce({ status: "sent" });
    expect((await POST(req("{}"))).status).toBe(200);
    core.mockResolvedValueOnce({ status: "error", message: "x" });
    expect((await POST(req("{}"))).status).toBe(400);
    core.mockResolvedValueOnce({ status: "busy", retryAfter: 42 });
    const busy = await POST(req("{}"));
    expect(busy.status).toBe(429);
    expect(busy.headers.get("retry-after")).toBe("42");
  });
  it("is never cached (LOG-08)", async () => {
    core.mockResolvedValue({ status: "sent" });
    expect((await POST(req("{}"))).headers.get("cache-control")).toBe("no-store");
  });
  it("is off in production unless explicitly enabled (SEC-45)", async () => {
    envState.APP_ENV = "production";
    expect((await POST(req("{}"))).status).toBe(404);
    process.env.ENABLE_SIGNUP_API = "1";
    core.mockResolvedValue({ status: "sent" });
    expect((await POST(req("{}"))).status).toBe(200);
  });
});

describe("POST /api/auth/signup size cap (SEC-12)", () => {
  it("rejects bodies over 8 KB before parsing (413)", async () => {
    const big = JSON.stringify({ email: "a@b.co", pad: "x".repeat(9000) });
    expect((await POST(req(big))).status).toBe(413);
    expect(core).not.toHaveBeenCalled();
  });
});

describe("chunked bodies (SEC-12)", () => {
  it("are capped while streaming, without trusting Content-Length", async () => {
    const big = new TextEncoder().encode("x".repeat(9000));
    const stream = new ReadableStream({ start(c) { c.enqueue(big.slice(0, 5000)); c.enqueue(big.slice(5000)); c.close(); } });
    const init = { method: "POST", body: stream, headers: { "content-type": "application/json" }, duplex: "half" };
    const r = new NextRequest("http://localhost:3000/api/auth/signup", init as unknown as ConstructorParameters<typeof NextRequest>[1]);
    expect((await POST(r)).status).toBe(413);
  });
});
