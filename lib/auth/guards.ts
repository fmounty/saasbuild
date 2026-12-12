import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AuthzError, roleAtLeast, type Role } from "./roles";
import { mustKeepMfa } from "./mfa";

/**
 * The real security boundary (SEC-30/31/32). Every Server Action and Route Handler starts with one
 * of these. Page-level redirects in the proxy are UX only.
 */

export type Session = {
  userId: string;
  email: string | undefined;
  aal: "aal1" | "aal2";
  supabase: Awaited<ReturnType<typeof createClient>>;
};

/**
 * MFA status from the SERVER, never from the session cookie. supabase-js's no-argument
 * getAuthenticatorAssuranceLevel() reads the factor list from the cookie's cached user, which can be
 * stale, or edited by the user on their own device to skip 2FA. Passing the (signed) access token
 * makes it re-fetch the user from Supabase. The aal claim itself comes from the signed JWT.
 */
export async function freshAssurance(auth: Pick<Session["supabase"]["auth"], "getSession"> & {
  mfa: Pick<Session["supabase"]["auth"]["mfa"], "getAuthenticatorAssuranceLevel">;
}) {
  const { data: s } = await auth.getSession();
  if (!s.session) return null;
  const { data, error } = await auth.mfa.getAuthenticatorAssuranceLevel(s.session.access_token);
  return error ? null : data;
}

/** Validates the user with Supabase (LOG-03: getUser, never a bare cookie decode). */
export async function requireUser(opts: { allowAal1?: boolean; allowMissingMfa?: boolean } = {}): Promise<Session> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthzError("unauthenticated");

  const aal = await freshAssurance(supabase.auth);
  // Fail CLOSED: if the server lookup fails we can't know whether 2FA is required (LOG-23).
  if (!aal) throw new AuthzError("unauthenticated");
  const current = aal.currentLevel === "aal2" ? "aal2" : "aal1";
  // LOG-23: if the user has a TOTP factor, they must have verified it this session.
  if (!opts.allowAal1 && aal.nextLevel === "aal2" && current !== "aal2") {
    throw new AuthzError("mfa_required");
  }
  // LOG-31/35: owners and platform admins must have 2FA. If they have no factor (new admin, or just
  // used a recovery code), everything except the Security page is blocked until they set one up.
  if (!opts.allowMissingMfa && aal.nextLevel !== "aal2" && (await mustKeepMfa(data.user.id))) {
    throw new AuthzError("mfa_enrolment_required");
  }
  return { userId: data.user.id, email: data.user.email, aal: current, supabase };
}

/** SEC-34: the workspace role comes from the database (RLS-protected), never from the request. */
export async function requireMembership(workspaceId: string, minRole: Role = "viewer") {
  const session = await requireUser();
  const { data, error } = await session.supabase
    .from("memberships")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", session.userId)
    .maybeSingle();
  if (error || !data || !roleAtLeast(data.role, minRole)) throw new AuthzError("forbidden");
  return { ...session, workspaceId, role: data.role as Role };
}

/**
 * SEC-31: platform admin = row in platform_admins (service-role-only table) AND MFA verified (aal2).
 * Never trusts user_metadata, cookies other than the Supabase session, or client flags (SEC-32).
 */
export async function requireAdmin() {
  const session = await requireUser();
  if (session.aal !== "aal2") throw new AuthzError("mfa_required");
  const { data, error } = await createAdminClient()
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", session.userId)
    .maybeSingle();
  if (error || !data) throw new AuthzError("forbidden");
  return session;
}
