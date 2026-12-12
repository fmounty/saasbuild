/**
 * Open-redirect protection: only same-site relative paths are allowed as a `next` target.
 * Rejects absolute URLs, protocol-relative `//evil.com`, backslash tricks and control characters.
 */
export function safeNext(next: unknown, fallback = "/app"): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 512) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(next)) return fallback;
  try {
    const u = new URL(next, "http://x.invalid");
    if (u.host !== "x.invalid") return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}
