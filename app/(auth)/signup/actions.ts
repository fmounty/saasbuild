"use server";
// public: sign-up is an unauthenticated entry point (SEC-30 exception). Every other control applies.

import { z } from "zod";
import { env } from "@/lib/env";
import { createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkPassword } from "@/lib/security/password-policy";
import { checkBreached } from "@/lib/security/hibp";
import { limitInOrder, retryAfterSeconds } from "@/lib/security/ratelimit";
import { clientIp, forwardedIp, hashIp, loadTestClientId } from "@/lib/security/request-context";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { CONSENT } from "@/lib/legal/consent";

export type SignUpState =
  | { status: "idle" }
  | { status: "sent" } // identical whether or not the email already exists (LOG enumeration rule, §3)
  | { status: "error"; message: string; field?: "email" | "password" | "terms" | "captcha" }
  | { status: "busy"; retryAfter: number };

const Input = z.object({
  email: z.email().max(254).transform((e) => e.trim().toLowerCase()),
  password: z.string().max(512),
  terms: z.literal("on", { error: "Please agree to the Terms to continue." }),
  marketing: z.literal("on").optional(),
  "cf-turnstile-response": z.string().max(2048).optional(),
});

export async function signUp(_prev: SignUpState, formData: FormData): Promise<SignUpState> {
  return signUpCore(Object.fromEntries(formData));
}

/** Shared by the form (above) and the JSON endpoint /api/auth/signup. Every control lives here. */
export async function signUpCore(fields: Record<string, unknown>): Promise<SignUpState> {
  const t0 = performance.now();
  const timing: Record<string, number> = {};
  const lap = (k: string, since: number) => (timing[k] = Math.round(performance.now() - since));

  const ip = await clientIp();
  const clientKey = (await loadTestClientId()) ?? ip;

  // SEC-12: per-IP limit FIRST, then the site-wide breaker, so only requests that passed their own limit
  // count towards the shared one (otherwise a single bot can shut sign-up for everyone; TESTING §5).
  const rl = await limitInOrder([
    ["signup:ip", clientKey],
    ["signup:global", "all"],
  ]);
  lap("limits", t0);
  if (!rl.success) return { status: "busy", retryAfter: retryAfterSeconds(rl) };

  const parsed = Input.safeParse(fields);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0] === "terms" ? "terms" : issue?.path[0] === "email" ? "email" : undefined;
    return { status: "error", field, message: field === "email" ? "Enter a valid email address." : issue?.message ?? "Check the form and try again." };
  }
  const { email, password, marketing } = parsed.data;
  const captchaToken = parsed.data["cf-turnstile-response"];

  // The three checks are independent, so run them at the same time (two are network round trips).
  const t1 = performance.now();
  const [human, policy, breach] = await Promise.all([
    verifyTurnstile(captchaToken, ip),
    Promise.resolve(checkPassword(password, { email })), // LOG-10…12: same rules as the browser checklist
    checkBreached(password), // LOG-13
  ]);
  lap("checks", t1);

  if (!human) {
    return { status: "error", field: "captcha", message: "We couldn't confirm you're human. Please try again." };
  }
  if (!policy.ok) {
    const first = policy.rules.find((r) => !r.met);
    return { status: "error", field: "password", message: `Password: ${first?.label.toLowerCase() ?? "too weak"}.` };
  }
  if (breach.breached === true) {
    return { status: "error", field: "password", message: "This password has appeared in a data breach. Please choose another." };
  }
  // LOG-13 fails open: if HIBP is unreachable, sign-up continues and the outage is logged.
  if (breach.breached === null) console.warn("[signup] HIBP unavailable:", breach.error);

  const t2 = performance.now();
  const auth = await createAuthClient(await forwardedIp(ip));
  const { data, error } = await auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${env().APP_ORIGIN}/auth/confirm` }, // Turnstile verified above, by us only (SEC-21)
  });
  lap("supabase", t2);

  if (error) {
    // Don't leak which check failed. Rate-limit and server errors become "busy".
    if (error.status === 429) return { status: "busy", retryAfter: 60 };
    if (error.code === "weak_password") return { status: "error", field: "password", message: "Please choose a stronger password." };
    console.error("[signup] supabase error", error.code, error.status);
    return { status: "busy", retryAfter: 30 };
  }

  // Consent evidence (COMPLIANCE §4). Existing-email sign-ups come back with no identities: record nothing.
  const userId = data.user && (data.user.identities?.length ?? 0) > 0 ? data.user.id : null;
  if (userId && env().SUPABASE_SECRET_KEY) {
    const ipHash = await hashIp(ip);
    const rows = [
      { user_id: userId, form: "signup", text_version: CONSENT.signup, granted: true, ip_hash: ipHash },
      { user_id: userId, form: "marketing", text_version: CONSENT.marketing, granted: marketing === "on", ip_hash: ipHash },
    ];
    const t3 = performance.now();
    const { error: consentErr } = await createAdminClient().from("consents").insert(rows);
    lap("consent", t3);
    if (consentErr) console.error("[signup] consent insert failed", consentErr.code);
  }

  lap("total", t0);
  console.info(`[signup-timing] ${JSON.stringify(timing)}`); // durations only, no personal data
  return { status: "sent" };
}
