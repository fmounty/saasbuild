import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/** The load-test bypass and IP handling must be impossible to use outside staging (TESTING §5, SEC-11). */
const hdrs = new Map<string, string>();
vi.mock("next/headers", () => ({ headers: async () => ({ get: (k: string) => hdrs.get(k.toLowerCase()) ?? null }) }));
const envState: Record<string, string | undefined> = {};
vi.mock("@/lib/env", () => ({ env: () => ({ IP_HASH_SALT: "test-salt-0123456789", ...envState }) }));
const { clientIp, forwardedIp, loadTestClientId } = await import("@/lib/security/request-context");

const SECRET = "x".repeat(40);
const sign = (id: string) => crypto.createHmac("sha256", SECRET).update(id).digest("hex");

beforeEach(() => {
  hdrs.clear();
  for (const k of Object.keys(envState)) delete envState[k];
});

describe("load-test client signature", () => {
  it("is accepted on staging with a valid HMAC", async () => {
    Object.assign(envState, { APP_ENV: "staging", LOADTEST_BYPASS_SECRET: SECRET });
    hdrs.set("x-loadtest-client", "vu-1").set("x-loadtest-sig", sign("vu-1"));
    expect(await loadTestClientId()).toBe("loadtest:vu-1");
  });
  it("is ignored in production even with a valid signature", async () => {
    Object.assign(envState, { APP_ENV: "production", LOADTEST_BYPASS_SECRET: SECRET });
    hdrs.set("x-loadtest-client", "vu-1").set("x-loadtest-sig", sign("vu-1"));
    expect(await loadTestClientId()).toBeNull();
    expect(await forwardedIp("81.2.69.160")).toBe("81.2.69.160");
  });
  it("is rejected with a wrong signature", async () => {
    Object.assign(envState, { APP_ENV: "staging", LOADTEST_BYPASS_SECRET: SECRET });
    hdrs.set("x-loadtest-client", "vu-1").set("x-loadtest-sig", sign("vu-2"));
    expect(await loadTestClientId()).toBeNull();
  });
  it("gives each signed client a stable private-range IP to forward", async () => {
    Object.assign(envState, { APP_ENV: "staging", LOADTEST_BYPASS_SECRET: SECRET });
    hdrs.set("x-loadtest-client", "vu-7").set("x-loadtest-sig", sign("vu-7"));
    const a = await forwardedIp("1.1.1.1");
    expect(a).toMatch(/^10\.\d+\.\d+\.\d+$/);
    expect(await forwardedIp("1.1.1.1")).toBe(a);
  });
});

describe("clientIp", () => {
  it("uses Vercel's x-real-ip when present", async () => {
    Object.assign(envState, { APP_ENV: "production" });
    hdrs.set("x-real-ip", "81.2.69.160").set("x-forwarded-for", "6.6.6.6");
    expect(await clientIp()).toBe("81.2.69.160");
  });
  it("never trusts a client-set X-Forwarded-For outside local", async () => {
    Object.assign(envState, { APP_ENV: "production" });
    hdrs.set("x-forwarded-for", "6.6.6.6");
    expect(await clientIp()).toBe("0.0.0.0");
  });
});
