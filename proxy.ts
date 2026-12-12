import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { buildCsp, makeNonce, SECURITY_HEADERS } from "@/lib/security/headers";
import { hardenCookie } from "@/lib/supabase/cookies";

/**
 * Runs before every page render:
 * 1. Fresh CSP nonce per request (SEC-43) + security headers (SEC-44)
 * 2. Refreshes the Supabase session and rewrites cookies as HttpOnly (LOG-01/04)
 * 3. Redirects signed-out users away from /app and /admin. This is UX only; the real checks are
 *    requireUser/requireAdmin inside every action (SEC-30/31).
 */
const PROTECTED = [/^\/app(\/|$)/, /^\/admin(\/|$)/];

export async function proxy(request: NextRequest) {
  const nonce = makeNonce();
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development" });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  let signedIn = false;
  if (url && key) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          for (const { name, value } of toSet) request.cookies.set(name, value);
          response = NextResponse.next({ request: { headers: requestHeaders } });
          for (const { name, value, options } of toSet) response.cookies.set(name, value, hardenCookie(options));
        },
      },
      auth: { flowType: "pkce", detectSessionInUrl: false },
    });
    // getUser() validates with Supabase and refreshes an expired access token if needed.
    const { data } = await supabase.auth.getUser();
    signedIn = Boolean(data.user);
  }

  const path = request.nextUrl.pathname;
  if (!signedIn && PROTECTED.some((re) => re.test(path))) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", path);
    response = NextResponse.redirect(login);
  }

  response.headers.set("Content-Security-Policy", csp);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
  if (/^\/(login|signup|reset|auth)(\/|$)/.test(path)) response.headers.set("Cache-Control", "no-store"); // LOG-08
  if (/^\/(auth\/confirm|reset\/update)(\/|$)/.test(path)) response.headers.set("Referrer-Policy", "no-referrer"); // LOG-41
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
