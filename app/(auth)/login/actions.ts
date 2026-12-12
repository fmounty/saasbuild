"use server";
// public: sign-in is an unauthenticated entry point (SEC-30 exception). Every other control applies.

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { limit, limitAll, retryAfterSeconds, used } from "@/lib/security/ratelimit";
import { clientIp, loadTestClientId } from "@/lib/security/request-context";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { safeNext } from "@/lib/auth/redirect";
import { atLeast } from "@/lib/auth/timing";
import { busy, fail, type FormState } from "@/lib/auth/form-state";
import { audit } from "@/lib/audit";
import { freshAssurance } from "@/lib/auth/guards";

const GENERIC = "Email or password is incorrect."; // LOG-21: one message for every failure
const CAPTCHA_AFTER_FAILURES = 3; // LOG-22
const email = z.email().max(254).transform((e) => e.trim().toLowerCase());

/** After any successful first factor: go to the TOTP step if the account has one (LOG-23). */
async function finishSignIn(supabase: Awaited<ReturnType<typeof createClient>>, next: string, userId?: string) {
  const aal = await freshAssurance(supabase);
  await audit("auth.sign_in.first_factor", { actorId: userId });
  // Fail closed: if we can't confirm the MFA status, send them to the 2FA step (it re-checks).
  if (!aal || (aal.nextLevel === "aal2" && aal.currentLevel !== "aal2")) {
    redirect(`/login/mfa?next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

// ---------------------------------------------------------------- password
const PasswordInput = z.object({
  email,
  password: z.string().min(1).max(512),
  next: z.string().optional(),
  "cf-turnstile-response": z.string().max(2048).optional(),
});

export async function signInWithPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = PasswordInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(GENERIC);
  const { email: em, password } = parsed.data;
  const next = safeNext(parsed.data.next);
  const ip = await clientIp();
  const clientKey = (await loadTestClientId()) ?? ip;

  // SEC-11: per email+IP and per IP. Counted on every attempt.
  const rl = await limitAll([
    ["login:email_ip", `${em}|${clientKey}`],
    ["login:ip", clientKey],
  ]);
  if (!rl.success) return busy(retryAfterSeconds(rl));

  // LOG-22: after 3 FAILED attempts for this email (from any IP), Turnstile is required.
  const needsCaptcha = (await used("login:fail_email", em)) >= CAPTCHA_AFTER_FAILURES;
  const token = parsed.data["cf-turnstile-response"];
  if (needsCaptcha && !(await verifyTurnstile(token, ip))) {
    return fail("Please confirm you're human, then try again.", "captcha", true);
  }

  // Turnstile is verified by us only. Supabase CAPTCHA stays off: tokens are single-use (SEC-21).
  const supabase = await createClient({ forwardedFor: ip });
  const { data, error } = await atLeast(450, supabase.auth.signInWithPassword({ email: em, password }));
  if (error || !data.user) {
    if (error?.status === 429) return busy(60);
    await limit("login:fail_email", em);
    await audit("auth.sign_in.failed", { target: "password" });
    const failures = await used("login:fail_email", em);
    // LOG-21 exception: Supabase only says "email not confirmed" AFTER the password matched,
    // so this message reveals nothing to someone who doesn't already know the password.
    return fail(
      error?.code === "email_not_confirmed" ? "Please confirm your email first. Check your inbox for the link." : GENERIC,
      undefined,
      failures >= CAPTCHA_AFTER_FAILURES,
    );
  }
  await finishSignIn(supabase, next, data.user.id);
  return { status: "ok" }; // unreachable: finishSignIn redirects
}

// ---------------------------------------------------------------- email one-time code (LOG-20)
const OtpSendInput = z.object({ email, "cf-turnstile-response": z.string().max(2048).optional() });

export async function sendEmailCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = OtpSendInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Enter a valid email address.", "email");
  const ip = await clientIp();
  const clientKey = (await loadTestClientId()) ?? ip;
  const em = parsed.data.email;

  const rl = await limitAll([
    ["otp_send:email_min", em],
    ["otp_send:email", em],
    ["otp_send:ip", clientKey],
  ]);
  if (!rl.success) return busy(retryAfterSeconds(rl));
  const token = parsed.data["cf-turnstile-response"];
  if (!(await verifyTurnstile(token, ip))) return fail("Please confirm you're human, then try again.", "captcha", true);

  const supabase = await createClient({ forwardedFor: ip });
  // shouldCreateUser:false → codes are only sent to existing accounts, but the reply is identical either way.
  await atLeast(450, supabase.auth.signInWithOtp({ email: em, options: { shouldCreateUser: false } }));
  return { status: "ok", message: `If ${em} has an account, we've emailed a 6-digit code. It expires in 30 minutes.` };
}

const OtpVerifyInput = z.object({
  email,
  code: z.string().trim().regex(/^\d{6}$/),
  next: z.string().optional(),
});

export async function verifyEmailCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = OtpVerifyInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Enter the 6-digit code from the email.", "code");
  const ip = await clientIp();
  const rl = await limitAll([
    ["verify:email", `${parsed.data.email}|${(await loadTestClientId()) ?? ip}`], // per email+IP
    ["verify:email_any", parsed.data.email], // per-account ceiling: a botnet can't get 10 guesses per IP
    ["login:ip", (await loadTestClientId()) ?? ip],
  ]);
  if (!rl.success) return busy(retryAfterSeconds(rl));

  const supabase = await createClient({ forwardedFor: ip });
  const { data, error } = await supabase.auth.verifyOtp({ email: parsed.data.email, token: parsed.data.code, type: "email" });
  if (error || !data.user) return fail("That code is wrong or has expired.", "code");
  await finishSignIn(supabase, safeNext(parsed.data.next), data.user.id);
  return { status: "ok" };
}
