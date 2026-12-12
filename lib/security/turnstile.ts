import "server-only";
import { env } from "@/lib/env";

/**
 * Server-side Turnstile check (SEC-12/19). Supabase Auth also verifies the same token when CAPTCHA
 * protection is enabled in the dashboard, so a direct API call can't skip it either.
 * Locally, with no secret configured, verification is skipped. Production refuses to boot without one (lib/env.ts).
 */
export async function verifyTurnstile(token: string | null | undefined, ip: string): Promise<boolean> {
  const secret = env().TURNSTILE_SECRET_KEY;
  if (!secret) return env().APP_ENV === "local";
  if (!token || token.length > 2048) return false;
  try {
    const body = new FormData();
    body.set("secret", secret);
    body.set("response", token);
    body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(3000),
    });
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false; // fail closed
  }
}
