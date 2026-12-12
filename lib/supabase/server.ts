import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { hardenCookie } from "./cookies";

/**
 * The ONLY Supabase client the app uses for user requests (LOG-02). Server Components,
 * Server Actions and Route Handlers only. The session lives in HttpOnly cookies (LOG-01).
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env();

  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, hardenCookie(options));
        } catch {
          // Called from a Server Component: cookies are read-only there. The proxy refreshes them instead.
        }
      },
    },
    auth: { flowType: "pkce", autoRefreshToken: false, detectSessionInUrl: false, persistSession: true },
  });
}

/**
 * Auth-only client for calls made on behalf of a signed-out visitor (sign-up, sign-in, codes, reset, links).
 * It forwards the visitor's IP with `Sb-Forwarded-For` so Supabase Auth's own per-IP limits apply to each
 * visitor, not to our one server. Supabase only honours that header with a SECRET key (and with
 * "IP address forwarding" enabled on the project). The secret key would bypass RLS on data queries, so
 * this returns a narrow wrapper: no `.from()`, no storage, no RPC, no `auth.admin`.
 */
export type VisitorAuth = {
  signUp: SupabaseClient["auth"]["signUp"];
  signInWithPassword: SupabaseClient["auth"]["signInWithPassword"];
  signInWithOtp: SupabaseClient["auth"]["signInWithOtp"];
  verifyOtp: SupabaseClient["auth"]["verifyOtp"];
  resetPasswordForEmail: SupabaseClient["auth"]["resetPasswordForEmail"];
  getSession: SupabaseClient["auth"]["getSession"];
  mfa: { getAuthenticatorAssuranceLevel: SupabaseClient["auth"]["mfa"]["getAuthenticatorAssuranceLevel"] };
};

let warnedNoSecret = false;

export async function createAuthClient(forwardedIp: string): Promise<VisitorAuth> {
  const cookieStore = await cookies();
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, APP_ENV } = env();
  if (!SUPABASE_SECRET_KEY && APP_ENV !== "local" && !warnedNoSecret) {
    warnedNoSecret = true; // SEC-21: without the secret key, Supabase sees every visitor as our server's IP
    console.warn("[supabase] SUPABASE_SECRET_KEY not set: visitor IPs are NOT forwarded to Supabase Auth");
  }
  const client = createServerClient(SUPABASE_URL, SUPABASE_SECRET_KEY ?? SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, hardenCookie(options));
        } catch {
          /* read-only context */
        }
      },
    },
    auth: { flowType: "pkce", autoRefreshToken: false, detectSessionInUrl: false, persistSession: true },
    global: { headers: SUPABASE_SECRET_KEY ? { "sb-forwarded-for": forwardedIp } : {} },
  });
  const a = client.auth;
  // Least privilege (SEC-02): expose only what visitor flows need. In particular NOT `auth.admin`,
  // which would be signed with the secret key.
  return {
    signUp: a.signUp.bind(a),
    signInWithPassword: a.signInWithPassword.bind(a),
    signInWithOtp: a.signInWithOtp.bind(a),
    verifyOtp: a.verifyOtp.bind(a),
    resetPasswordForEmail: a.resetPasswordForEmail.bind(a),
    getSession: a.getSession.bind(a),
    mfa: { getAuthenticatorAssuranceLevel: a.mfa.getAuthenticatorAssuranceLevel.bind(a.mfa) },
  };
}
