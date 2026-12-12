import { beforeEach, describe, expect, it } from "vitest";
import { __resetMemoryLimiter, limit, limitAll, limitInOrder, LIMITS, used } from "@/lib/security/ratelimit";
import { buildCsp, SECURITY_HEADERS, makeNonce } from "@/lib/security/headers";
import { hardenCookie } from "@/lib/supabase/cookies";
import { roleAtLeast } from "@/lib/auth/roles";

describe("rate limits (SECURITY_RULES §4)", () => {
  beforeEach(() => __resetMemoryLimiter());

  it("SEC-11: the 6th login attempt for one email+IP in 15 minutes is refused", async () => {
    const results = [];
    for (let i = 0; i < 6; i++) results.push((await limit("login:email_ip", "a@b.c|1.2.3.4")).success);
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it("SEC-12: one IP gets 5 sign-ups an hour; other IPs are unaffected", async () => {
    for (let i = 0; i < 5; i++) expect((await limit("signup:ip", "9.9.9.9")).success).toBe(true);
    expect((await limit("signup:ip", "9.9.9.9")).success).toBe(false);
    expect((await limit("signup:ip", "8.8.8.8")).success).toBe(true);
  });

  it("SEC-15: the 11th 2FA/recovery attempt in 15 minutes is refused", async () => {
    for (let i = 0; i < 10; i++) expect((await limit("verify:user", "u1")).success).toBe(true);
    expect((await limit("verify:user", "u1")).success).toBe(false);
  });

  it("LOG-22: failure counter can be read without counting, so the captcha threshold is exact", async () => {
    expect(await used("login:fail_email", "a@b.c")).toBe(0);
    for (let i = 0; i < 3; i++) await limit("login:fail_email", "a@b.c");
    expect(await used("login:fail_email", "a@b.c")).toBe(3);
    expect(await used("login:fail_email", "a@b.c")).toBe(3); // reading twice doesn't add
    expect(await used("login:fail_email", "other@b.c")).toBe(0); // per email, any IP
  });

  it("SEC-16: sensitive account changes are capped at 10 an hour and fail closed", async () => {
    expect(LIMITS["sensitive:user"]).toMatchObject({ limit: 10, window: "1 h", failClosed: true });
  });

  it("a bot's blocked sign-ups don't use up the site-wide allowance (limitInOrder)", async () => {
    for (let i = 0; i < 400; i++) await limitInOrder([["signup:ip", "bot"], ["signup:global", "all"]]);
    // Only the bot's first 5 (per-IP allowance) reached the global bucket.
    expect(await used("signup:global", "all")).toBe(5);
    expect((await limitInOrder([["signup:ip", "real-person"], ["signup:global", "all"]])).success).toBe(true);
  });

  it("limitAll reports which limit failed", async () => {
    for (let i = 0; i < LIMITS["reset:email"].limit; i++) await limit("reset:email", "x@y.z");
    const r = await limitAll([["reset:ip", "1.1.1.1"], ["reset:email", "x@y.z"]]);
    expect(r.success).toBe(false);
    expect(r.name).toBe("reset:email");
  });

  it("every auth limiter fails closed if the backend is down", () => {
    for (const name of ["login:email_ip", "signup:ip", "reset:email", "otp_send:email", "verify:user"] as const) {
      expect(LIMITS[name].failClosed).toBe(true);
    }
  });
});

describe("CSP + headers (SEC-43/44)", () => {
  const csp = buildCsp("abc123");
  it("uses a nonce with strict-dynamic and no unsafe-inline scripts", () => {
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("unsafe-inline");
    expect(script).not.toContain("unsafe-eval");
  });
  it("blocks framing, plugins and base-tag hijacking", () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
  });
  it("only allows eval in development", () => {
    expect(buildCsp("n", { dev: true })).toContain("'unsafe-eval'");
  });
  it("sets HSTS for 2 years and nosniff", () => {
    expect(SECURITY_HEADERS["Strict-Transport-Security"]).toContain("max-age=63072000");
    expect(SECURITY_HEADERS["X-Content-Type-Options"]).toBe("nosniff");
  });
  it("nonces are random per request", () => {
    expect(makeNonce()).not.toBe(makeNonce());
  });
});

describe("session cookies (LOG-01)", () => {
  it("are forced HttpOnly, Secure and SameSite=Lax whatever the library asks for", () => {
    const c = hardenCookie({ httpOnly: false, secure: false, sameSite: "none", maxAge: 100 }, true);
    expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 100 });
  });
});

describe("roles (SEC-34)", () => {
  it("orders viewer < editor < owner and rejects unknown roles", () => {
    expect(roleAtLeast("owner", "editor")).toBe(true);
    expect(roleAtLeast("viewer", "editor")).toBe(false);
    expect(roleAtLeast("admin", "viewer")).toBe(false);
    expect(roleAtLeast(undefined, "viewer")).toBe(false);
  });
});
