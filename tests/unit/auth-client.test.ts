import { describe, expect, it, vi } from "vitest";

/** createAuthClient: Sb-Forwarded-For + secret key (SEC-21), narrow surface (SEC-02). */
const created: { key: string; headers: Record<string, string> }[] = [];
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
const envState: Record<string, string | undefined> = { SUPABASE_URL: "http://x", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };
vi.mock("@/lib/env", () => ({ env: () => envState }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, key: string, opts: { global?: { headers?: Record<string, string> } }) => {
    created.push({ key, headers: opts.global?.headers ?? {} });
    const fn = async () => ({});
    return { auth: { signUp: fn, signInWithPassword: fn, signInWithOtp: fn, verifyOtp: fn, resetPasswordForEmail: fn, getSession: fn,
      mfa: { getAuthenticatorAssuranceLevel: fn }, admin: { deleteUser: fn } } };
  },
}));
const { createAuthClient } = await import("@/lib/supabase/server");

describe("createAuthClient", () => {
  it("with a secret key: uses it and forwards the visitor IP as sb-forwarded-for", async () => {
    envState.SUPABASE_SECRET_KEY = "sb_secret_x";
    await createAuthClient("81.2.69.160");
    expect(created.at(-1)).toEqual({ key: "sb_secret_x", headers: { "sb-forwarded-for": "81.2.69.160" } });
  });
  it("without a secret key: falls back to the publishable key and sends no forwarding header", async () => {
    delete envState.SUPABASE_SECRET_KEY;
    await createAuthClient("81.2.69.160");
    expect(created.at(-1)).toEqual({ key: "sb_publishable_x", headers: {} });
  });
  it("exposes only visitor methods, never auth.admin", async () => {
    envState.SUPABASE_SECRET_KEY = "sb_secret_x";
    const a = await createAuthClient("1.1.1.1");
    expect(Object.keys(a).sort()).toEqual(["getSession", "mfa", "resetPasswordForEmail", "signInWithOtp", "signInWithPassword", "signUp", "verifyOtp"]);
    expect("admin" in a).toBe(false);
  });
});
