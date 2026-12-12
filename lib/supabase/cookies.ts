import type { CookieOptions } from "@supabase/ssr";

/**
 * LOG-01: every auth cookie is HttpOnly + Secure + SameSite=Lax.
 * We override whatever @supabase/ssr suggests, because its defaults keep the cookie
 * readable by JavaScript (for its browser client, which we never ship).
 */
export function hardenCookie(options: CookieOptions = {}, secure = process.env.NODE_ENV !== "development"): CookieOptions {
  return {
    ...options,
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
  };
}
