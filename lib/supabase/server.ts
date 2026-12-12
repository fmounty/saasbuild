import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { hardenCookie } from "./cookies";

/**
 * The ONLY Supabase client the app uses for user requests (LOG-02). Server Components,
 * Server Actions and Route Handlers only. The session lives in HttpOnly cookies (LOG-01).
 */
export async function createClient(opts: { forwardedFor?: string; captchaToken?: string } = {}) {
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
    global: {
      // Forward the end user's IP so Supabase Auth's own limits apply per user, not per server (TESTING.md §5).
      headers: opts.forwardedFor ? { "X-Forwarded-For": opts.forwardedFor } : {},
    },
  });
}
