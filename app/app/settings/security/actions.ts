"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { issueRecoveryCodes } from "@/lib/auth/mfa";
import { busy, fail, type FormState } from "@/lib/auth/form-state";
import { limit, retryAfterSeconds } from "@/lib/security/ratelimit";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

/**
 * TOTP management (LOG-30…36). requireUser() already demands aal2 whenever a factor exists,
 * so changing 2FA settings always needs a fresh second factor.
 */

export type EnrolState =
  | FormState
  | { status: "enrolling"; factorId: string; qr: string; secret: string }
  | { status: "codes"; codes: string[] };

export async function startEnrolment(): Promise<EnrolState> {
  const s = await requireUser();
  const rl = await limit("app:user", s.userId);
  if (!rl.success) return busy(retryAfterSeconds(rl));

  const { data: list } = await s.supabase.auth.mfa.listFactors();
  if ((list?.totp?.length ?? 0) >= 2) return fail("You already have two authenticators. Remove one first."); // LOG-30
  // Clear abandoned, unverified enrolments so they don't pile up.
  for (const f of list?.all ?? []) {
    if (f.factor_type === "totp" && f.status === "unverified") await s.supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await s.supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`,
    issuer: "Mergeletter",
  });
  if (error || !data) return fail("Couldn't start set-up. Please try again.");
  return { status: "enrolling", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

const ConfirmInput = z.object({ factorId: z.uuid(), code: z.string().trim().regex(/^\d{6}$/) });

export async function confirmEnrolment(_prev: EnrolState, formData: FormData): Promise<EnrolState> {
  const s = await requireUser();
  const parsed = ConfirmInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Enter the 6-digit code from your authenticator app.", "code");
  const rl = await limit("verify:user", s.userId);
  if (!rl.success) return busy(retryAfterSeconds(rl));

  const { error } = await s.supabase.auth.mfa.challengeAndVerify({ factorId: parsed.data.factorId, code: parsed.data.code });
  if (error) return fail("That code didn't work. Check your device's clock and try the current code.", "code");

  const codes = await issueRecoveryCodes(s.userId);
  await s.supabase.auth.signOut({ scope: "others" }); // LOG-07
  await audit("auth.mfa.enrolled", { actorId: s.userId });
  revalidatePath("/app/settings/security");
  return { status: "codes", codes };
}

export async function regenerateRecoveryCodes(): Promise<EnrolState> {
  const s = await requireUser();
  if (s.aal !== "aal2") return fail("Set up an authenticator first.");
  const rl = await limit("sensitive:user", s.userId); // SEC-16: 10 argon2id hashes per call
  if (!rl.success) return busy(retryAfterSeconds(rl));
  const codes = await issueRecoveryCodes(s.userId);
  await s.supabase.auth.signOut({ scope: "others" }); // LOG-07
  await audit("auth.recovery_codes.regenerated", { actorId: s.userId });
  return { status: "codes", codes };
}

const RemoveInput = z.object({ factorId: z.uuid() });

export async function removeFactor(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await requireUser();
  if (s.aal !== "aal2") return fail("Verify with your authenticator first.");
  const parsed = RemoveInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Something went wrong. Please refresh and try again.");
  const rl = await limit("sensitive:user", s.userId); // SEC-16
  if (!rl.success) return busy(retryAfterSeconds(rl));

  const { data: list } = await s.supabase.auth.mfa.listFactors();
  const verified = list?.totp ?? [];
  if (!verified.some((f) => f.id === parsed.data.factorId)) {
    return fail("That authenticator wasn't found. Please refresh and try again.");
  }
  const isLast = verified.length === 1;
  // LOG-31: owners and platform admins can't drop to zero factors.
  if (isLast && (await mustKeepMfa(s.userId))) {
    return fail("Workspace owners and admins must keep two-factor authentication on. Add another authenticator first.");
  }
  const { error } = await s.supabase.auth.mfa.unenroll({ factorId: parsed.data.factorId });
  if (error) return fail("Couldn't remove that authenticator. Please try again.");
  if (isLast) {
    const { error: delErr } = await createAdminClient().from("recovery_codes").delete().eq("user_id", s.userId);
    if (delErr) console.error("[mfa] recovery code cleanup failed", delErr.code);
  }
  await s.supabase.auth.signOut({ scope: "others" }); // LOG-07: a stolen session elsewhere stops working
  await audit("auth.mfa.removed", { actorId: s.userId, target: parsed.data.factorId });
  revalidatePath("/app/settings/security");
  return { status: "ok", message: "Authenticator removed. Your other devices were signed out." };
}

async function mustKeepMfa(userId: string): Promise<boolean> {
  const db = createAdminClient();
  const [{ count: owner }, { count: admin }] = await Promise.all([
    db.from("memberships").select("user_id", { count: "exact", head: true }).eq("user_id", userId).eq("role", "owner"),
    db.from("platform_admins").select("user_id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  return (owner ?? 0) > 0 || (admin ?? 0) > 0;
}
