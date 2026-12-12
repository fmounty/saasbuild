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
 * this returns ONLY `.auth`: no `.from()`, no storage, no RPC.
 */
export async function createAuthClient(forwardedIp: string): Promise<SupabaseClient["auth"]> {
  const cookieStore = await cookies();
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY } = env();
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
  return client.auth;
}
