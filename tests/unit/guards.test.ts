import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * requireUser / requireAdmin decision table (SEC-30/31, LOG-23/31), with Supabase mocked.
 * The mocks model what the server says, so these tests pin down how we react to each answer.
 */
type Aal = { currentLevel: "aal1" | "aal2"; nextLevel: "aal1" | "aal2" } | null;
const state: { user: { id: string; email: string } | null; aal: Aal; aalError: boolean; mustKeep: boolean; isAdmin: boolean } = {
  user: null, aal: null, aalError: false, mustKeep: false, isAdmin: false,
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user }, error: state.user ? null : new Error("no user") }),
      getSession: async () => ({ data: { session: state.user ? { access_token: "signed.jwt.token" } : null } }),
      mfa: {
        getAuthenticatorAssuranceLevel: async (jwt?: string) => {
          if (!jwt) throw new Error("must pass the access token (never read MFA level from the cookie)");
          return state.aalError ? { data: null, error: new Error("boom") } : { data: state.aal, error: null };
        },
      },
    },
  }),
}));
vi.mock("@/lib/auth/mfa", () => ({ mustKeepMfa: async () => state.mustKeep }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.isAdmin ? { user_id: "u" } : null, error: null }) }) }) }),
  }),
}));

const { requireUser, requireAdmin } = await import("@/lib/auth/guards");
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));

beforeEach(() => {
  Object.assign(state, { user: { id: "u1", email: "a@b.co" }, aal: { currentLevel: "aal1", nextLevel: "aal1" }, aalError: false, mustKeep: false, isAdmin: false });
});

describe("requireUser", () => {
  it("no session → unauthenticated", async () => {
    state.user = null;
    expect(await code(requireUser())).toBe("unauthenticated");
  });
  it("member without 2FA → allowed", async () => {
    expect(await code(requireUser())).toBe("ok");
  });
  it("has 2FA but only passed the password (aal1) → mfa_required", async () => {
    state.aal = { currentLevel: "aal1", nextLevel: "aal2" };
    expect(await code(requireUser())).toBe("mfa_required");
  });
  it("…unless the caller is the 2FA step itself (allowAal1)", async () => {
    state.aal = { currentLevel: "aal1", nextLevel: "aal2" };
    expect(await code(requireUser({ allowAal1: true }))).toBe("ok");
  });
  it("MFA status lookup fails → fails CLOSED", async () => {
    state.aalError = true;
    expect(await code(requireUser())).toBe("unauthenticated");
  });
  it("owner/admin with no factor → mfa_enrolment_required", async () => {
    state.mustKeep = true;
    expect(await code(requireUser())).toBe("mfa_enrolment_required");
  });
  it("…but the Security page is allowed (allowMissingMfa)", async () => {
    state.mustKeep = true;
    expect(await code(requireUser({ allowMissingMfa: true }))).toBe("ok");
  });
  it("owner with a factor who passed it → allowed", async () => {
    state.mustKeep = true;
    state.aal = { currentLevel: "aal2", nextLevel: "aal2" };
    expect(await code(requireUser())).toBe("ok");
  });
});

describe("requireAdmin", () => {
  it("platform admin at aal2 → allowed", async () => {
    state.aal = { currentLevel: "aal2", nextLevel: "aal2" };
    state.isAdmin = true;
    expect(await code(requireAdmin())).toBe("ok");
  });
  it("platform admin at aal1 → mfa_required", async () => {
    state.aal = { currentLevel: "aal1", nextLevel: "aal2" };
    state.isAdmin = true;
    expect(await code(requireAdmin())).toBe("mfa_required");
  });
  it("aal2 but not in platform_admins → forbidden", async () => {
    state.aal = { currentLevel: "aal2", nextLevel: "aal2" };
    expect(await code(requireAdmin())).toBe("forbidden");
  });
});
