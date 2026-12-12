import "server-only";
import { headers } from "next/headers";
import { env } from "@/lib/env";

/**
 * Client IP as seen by Vercel. `x-real-ip` is set by Vercel's edge and can't be spoofed by the client.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const real = h.get("x-real-ip");
  if (real) return real;
  // X-Forwarded-For can be set by the client, so it's only trusted in local development (and tests).
  if (env().APP_ENV === "local") return h.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  return "0.0.0.0"; // unknown: every such request shares one bucket, which fails safe
}

/**
 * The IP to forward to Supabase Auth. Normally the visitor's IP. For signed load-test clients (staging only)
 * we derive a stable private-range address per client, so Supabase sees them as different people too.
 */
export async function forwardedIp(ip: string): Promise<string> {
  const id = await loadTestClientId();
  if (!id) return ip;
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)));
  return `10.${buf[0]}.${buf[1]}.${Math.max(1, buf[2]!)}`;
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
  const ts = Number(h.get("x-loadtest-ts"));
  if (!id || !sig || !/^[a-z0-9-]{1,64}$/.test(id)) return null;
  // Signatures expire after an hour, so a leaked header pair stops working (SEC-11).
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 3_600_000) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(LOADTEST_BYPASS_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sigBytes = Uint8Array.from(sig.match(/.{2}/g) ?? [], (x) => Number.parseInt(x, 16));
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(`${id}.${ts}`));
  return ok ? `loadtest:${id}` : null;
}
