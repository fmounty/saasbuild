/**
 * SEC-43/44: Content Security Policy and security headers. Pure functions so they can be unit-tested.
 *
 * style-src allows 'unsafe-inline' on purpose: Motion and React render `style` attributes, which a
 * nonce can't cover. Inline *scripts* stay blocked. The script nonce + 'strict-dynamic' is the XSS control.
 */
export function buildCsp(nonce: string, opts: { dev?: boolean } = {}): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", "https://challenges.cloudflare.com", "https://*.paddle.com", "https://o4512586524983296.ingest.de.sentry.io", ...(opts.dev ? ["ws:"] : [])],
    "frame-src": ["https://challenges.cloudflare.com", "https://*.paddle.com"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "upgrade-insecure-requests": [],
  };
  return Object.entries(directives)
    .map(([k, v]) => (v.length ? `${k} ${v.join(" ")}` : k))
    .join("; ");
}

export const SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(self \"https://*.paddle.com\")",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Frame-Options": "DENY",
};

export function makeNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
