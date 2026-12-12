"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { AuthzError } from "@/lib/auth/roles";
import { consumeRecoveryCode, removeAllTotpFactors } from "@/lib/auth/mfa";
import { safeNext } from "@/lib/auth/redirect";
import { busy, fail, type FormState } from "@/lib/auth/form-state";
import { limit, retryAfterSeconds } from "@/lib/security/ratelimit";
import { audit } from "@/lib/audit";

/** Second step of sign-in (LOG-23). Requires a first-factor session (aal1); SEC-15 limits apply. */
async function session() {
  try {
    return await requireUser({ allowAal1: true, allowMissingMfa: true });
  } catch (e) {
    if (e instanceof AuthzError) redirect("/login");
    throw e;
  }
}

const TotpInput = z.object({ code: z.string().trim().regex(/^\d{6}$/), next: z.string().optional() });

export async function verifyTotp(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  const parsed = TotpInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Enter the 6-digit code from your authenticator app.", "code");

  const rl = await limit("verify:user", s.userId);
  if (!rl.success) return busy(retryAfterSeconds(rl)); // SEC-15 lockout; the breach is audited by the limiter

  const { data: factors } = await s.supabase.auth.mfa.listFactors();
  const totps = factors?.totp ?? [];
  if (totps.length === 0) redirect(safeNext(parsed.data.next));

  // LOG-30: a backup authenticator must work too, so try each verified factor.
  // SEC-15: every factor tried counts as one guess, so two factors don't double the guess budget.
  let ok = false;
  for (const [i, f] of totps.entries()) {
    if (i > 0) {
      const again = await limit("verify:user", s.userId);
      if (!again.success) return busy(retryAfterSeconds(again)); // lockout reached mid-way: say so
    }
    const { error } = await s.supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code: parsed.data.code });
    if (!error) { ok = true; break; }
  }
  if (!ok) {
    await audit("auth.mfa.failed", { actorId: s.userId });
    return fail("That code didn't work. Codes change every 30 seconds, so try the current one.", "code");
  }
  await audit("auth.mfa.verified", { actorId: s.userId });
  redirect(safeNext(parsed.data.next));
}

const RecoveryInput = z.object({ recovery_code: z.string().max(40) });

export async function redeemRecoveryCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  const parsed = RecoveryInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Enter one of your recovery codes.", "recovery_code");

  const rl = await limit("verify:user", s.userId);
  if (!rl.success) return busy(retryAfterSeconds(rl));

  if (!(await consumeRecoveryCode(s.userId, parsed.data.recovery_code))) {
    await audit("auth.recovery_code.failed", { actorId: s.userId });
    return fail("That recovery code is wrong or has already been used.", "recovery_code");
  }
  // LOG-35: the lost authenticator is removed; the user is sent to set up a new one straight away.
  try {
    await removeAllTotpFactors(s.userId);
  } catch (e) {
    console.error("[mfa] recovery cleanup failed", e instanceof Error ? e.message : e);
    return fail("Something went wrong. Your recovery code was used. Please contact support so we can help you back in.");
  }
  await s.supabase.auth.signOut({ scope: "others" });
  await audit("auth.recovery_code.used", { actorId: s.userId });
  redirect("/app/settings/security?reenrol=1");
}
