"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { env } from "@/lib/env";
import { createAuthClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/guards";
import { AuthzError } from "@/lib/auth/roles";
import { atLeast } from "@/lib/auth/timing";
import { busy, fail, type FormState } from "@/lib/auth/form-state";
import { checkPassword } from "@/lib/security/password-policy";
import { checkBreached } from "@/lib/security/hibp";
import { limit, limitAll, retryAfterSeconds } from "@/lib/security/ratelimit";
import { clientIp, forwardedIp, loadTestClientId } from "@/lib/security/request-context";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { audit } from "@/lib/audit";

// ---------------------------------------------------------------- request a reset link
// public: unauthenticated by nature. LOG-40: identical reply whether or not the account exists.
const RequestInput = z.object({
  email: z.email().max(254).transform((e) => e.trim().toLowerCase()),
  "cf-turnstile-response": z.string().max(2048).optional(),
});

export async function requestReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = RequestInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Enter a valid email address.", "email");
  const ip = await clientIp();
  const rl = await limitAll([
    ["reset:email", parsed.data.email],
    ["reset:ip", (await loadTestClientId()) ?? ip],
  ]); // SEC-13
  if (!rl.success) return busy(retryAfterSeconds(rl));
  const token = parsed.data["cf-turnstile-response"];
  if (!(await verifyTurnstile(token, ip))) return fail("Please confirm you're human, then try again.", "captcha");

  const auth = await createAuthClient(await forwardedIp(ip));
  await atLeast(450, auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${env().APP_ORIGIN}/auth/confirm`,
  }));
  return {
    status: "ok",
    message: `If ${parsed.data.email} has an account, we've sent a link to reset the password. It expires in 30 minutes.`,
  };
}

// ---------------------------------------------------------------- set the new password
const UpdateInput = z.object({ password: z.string().max(512) });

export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  let s;
  try {
    s = await requireUser(); // LOG-43: if TOTP is enrolled, this already demands aal2
  } catch (e) {
    if (e instanceof AuthzError && e.code === "mfa_required") redirect("/login/mfa?next=/reset/update");
    if (e instanceof AuthzError && e.code === "mfa_enrolment_required") redirect("/app/settings/security?next=/reset/update");
    if (e instanceof AuthzError) redirect("/login?error=link");
    throw e;
  }
  const parsed = UpdateInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Enter a new password.", "password");
  const rl = await limit("sensitive:user", s.userId); // SEC-16
  if (!rl.success) return busy(retryAfterSeconds(rl));

  const policy = checkPassword(parsed.data.password, { email: s.email });
  if (!policy.ok) {
    const first = policy.rules.find((r) => !r.met);
    return fail(`Password: ${first?.label.toLowerCase() ?? "too weak"}.`, "password");
  }
  const breach = await checkBreached(parsed.data.password);
  if (breach.breached === true) return fail("This password has appeared in a data breach. Please choose another.", "password");
  if (breach.breached === null) console.warn("[reset] HIBP unavailable, continuing (LOG-13 fail-open)", breach.error);

  const { error } = await s.supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") return fail("Choose a password you haven't used here before.", "password");
    if (error.code === "reauthentication_needed") redirect("/login?next=/reset/update");
    return fail("Couldn't update your password. Please try again.");
  }
  await s.supabase.auth.signOut({ scope: "others" }); // LOG-44
  await audit("auth.password.changed", { actorId: s.userId });
  redirect("/app?password=updated");
}
