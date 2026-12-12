import "server-only";
import { headers } from "next/headers";
import { env } from "@/lib/env";

/**
 * Client IP as seen by Vercel. `x-real-ip` is set by Vercel's edge and can't be spoofed by the client.
 * Locally there is no proxy, so we fall back to the first X-Forwarded-For hop.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
}

/** DAT-05: IPs are stored only as salted SHA-256 hashes. */
export async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(`${env().IP_HASH_SALT}:${ip}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * TESTING.md §5: on STAGING ONLY, the load test signs requests with an HMAC so 100 sign-ups from one
 * machine are treated as 100 different clients. Production refuses to boot with the secret set (lib/env.ts),
 * and this function returns null outside staging.
 */
export async function loadTestClientId(): Promise<string | null> {
  const { APP_ENV, LOADTEST_BYPASS_SECRET } = env();
  if (APP_ENV !== "staging" || !LOADTEST_BYPASS_SECRET) return null;
  const h = await headers();
  const id = h.get("x-loadtest-client");
  const sig = h.get("x-loadtest-sig");
  if (!id || !sig || !/^[a-z0-9-]{1,64}$/.test(id)) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(LOADTEST_BYPASS_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sigBytes = Uint8Array.from(sig.match(/.{2}/g) ?? [], (x) => Number.parseInt(x, 16));
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(id));
  return ok ? `loadtest:${id}` : null;
}
