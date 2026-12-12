import { beforeEach, describe, expect, it, vi } from "vitest";

/** signUpCore decision order and outcomes, with every dependency mocked (LOG §3, SEC-12/13, LOG-10…13). */
const s = {
  limitOk: true, human: true, breached: false as boolean | null,
  supaError: null as null | { status?: number; code?: string },
  forwarded: [] as string[],
};
vi.mock("@/lib/env", () => ({ env: () => ({ APP_ORIGIN: "http://localhost:3000", SUPABASE_SECRET_KEY: undefined }) }));
vi.mock("@/lib/security/request-context", () => ({
  clientIp: async () => "81.2.69.160",
  loadTestClientId: async () => null,
  forwardedIp: async (ip: string) => ip,
  hashIp: async () => "h".repeat(64),
}));
vi.mock("@/lib/security/ratelimit", () => ({
  limitInOrder: async () => (s.limitOk ? { success: true, reset: Date.now() } : { success: false, reset: Date.now() + 30_000 }),
  retryAfterSeconds: () => 30,
}));
vi.mock("@/lib/security/turnstile", () => ({ verifyTurnstile: async () => s.human }));
vi.mock("@/lib/security/hibp", () => ({
  checkBreached: async () => (s.breached === null ? { breached: null, error: "x" } : { breached: s.breached, count: s.breached ? 9 : 0 }),
}));
const signUp = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createAuthClient: async (ip: string) => {
    s.forwarded.push(ip);
    return { signUp: async (...a: unknown[]) => { signUp(...a); return { data: { user: { id: "u", identities: [{}] } }, error: s.supaError }; } };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: async () => ({ error: null }) }) }) }));
const { signUpCore } = await import("@/lib/auth/signup");

const good = { email: "New@Example.com", password: "violet tram oyster lantern", terms: "on" };
beforeEach(() => {
  Object.assign(s, { limitOk: true, human: true, breached: false, supaError: null, forwarded: [] });
  signUp.mockReset();
});

describe("signUpCore", () => {
  it("happy path: normalises the email and forwards the visitor IP to Supabase", async () => {
    expect(await signUpCore(good)).toEqual({ status: "sent" });
    expect(signUp.mock.calls[0]![0]).toMatchObject({ email: "new@example.com" });
    expect(s.forwarded).toEqual(["81.2.69.160"]);
  });
  it("rate limited → busy, before any other work", async () => {
    s.limitOk = false;
    expect(await signUpCore(good)).toEqual({ status: "busy", retryAfter: 30 });
    expect(signUp).not.toHaveBeenCalled();
  });
  it("terms must be accepted", async () => {
    expect(await signUpCore({ ...good, terms: undefined })).toMatchObject({ status: "error", field: "terms" });
  });
  it("Turnstile failure → captcha error, no Supabase call", async () => {
    s.human = false;
    expect(await signUpCore(good)).toMatchObject({ status: "error", field: "captcha" });
    expect(signUp).not.toHaveBeenCalled();
  });
  it("weak password → refused by the shared policy", async () => {
    expect(await signUpCore({ ...good, password: "password123456" })).toMatchObject({ status: "error", field: "password" });
  });
  it("breached password → refused", async () => {
    s.breached = true;
    expect(await signUpCore(good)).toMatchObject({ status: "error", message: expect.stringContaining("data breach") });
  });
  it("HIBP down → sign-up continues (LOG-13 fails open)", async () => {
    s.breached = null;
    expect(await signUpCore(good)).toEqual({ status: "sent" });
  });
  it("Supabase 429 → busy; other Supabase errors → busy (never leak which check failed)", async () => {
    s.supaError = { status: 429 };
    expect(await signUpCore(good)).toMatchObject({ status: "busy" });
    s.supaError = { status: 500, code: "unexpected" };
    expect(await signUpCore(good)).toMatchObject({ status: "busy" });
  });
});
