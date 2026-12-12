import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateCodes, hashCode, normalizeCode, verifyCode } from "./recovery-codes";

/** True for workspace owners and platform admins, who must keep 2FA on (LOG-31). Fails safe (true) on error. */
export const mustKeepMfa = cache(async (userId: string): Promise<boolean> => {
  const db = createAdminClient();
  const [owner, admin] = await Promise.all([
    db.from("memberships").select("user_id", { count: "exact", head: true }).eq("user_id", userId).eq("role", "owner"),
    db.from("platform_admins").select("user_id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (owner.error || admin.error) return true;
  return (owner.count ?? 0) > 0 || (admin.count ?? 0) > 0;
}); // cache(): at most once per request

/** Recovery-code storage (LOG-32). Service role only: users can't read the table (SEC-33 tests). */

export async function issueRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateCodes();
  const hashes = await Promise.all(codes.map(hashCode));
  const db = createAdminClient();
  const { error: delErr } = await db.from("recovery_codes").delete().eq("user_id", userId);
  if (delErr) throw new Error("recovery_codes_delete_failed");
  const { error } = await db.from("recovery_codes").insert(hashes.map((code_hash) => ({ user_id: userId, code_hash })));
  if (error) throw new Error("recovery_codes_insert_failed");
  return codes;
}

export async function remainingRecoveryCodes(userId: string): Promise<number> {
  const { count } = await createAdminClient()
    .from("recovery_codes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("used_at", null);
  return count ?? 0;
}

/** Marks the matching code used. Returns false for wrong, malformed or already-used codes. */
export async function consumeRecoveryCode(userId: string, input: string): Promise<boolean> {
  const code = normalizeCode(input);
  if (!code) return false;
  const db = createAdminClient();
  const { data } = await db.from("recovery_codes").select("id, code_hash").eq("user_id", userId).is("used_at", null);
  for (const row of data ?? []) {
    if (await verifyCode(row.code_hash, code)) {
      // `used_at is null` in the update guards against two requests racing to use the same code.
      const { data: updated } = await db
        .from("recovery_codes")
        .update({ used_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("used_at", null)
        .select("id");
      return (updated?.length ?? 0) === 1;
    }
  }
  return false;
}

/** After a recovery code is used: remove the lost authenticator so the user must enrol a new one (LOG-35). */
export async function removeAllTotpFactors(userId: string) {
  const db = createAdminClient();
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error("mfa_list_failed");
  for (const f of data?.factors ?? []) {
    if (f.factor_type !== "totp") continue;
    const { error: delErr } = await db.auth.admin.mfa.deleteFactor({ userId, id: f.id });
    if (delErr) throw new Error("mfa_delete_failed");
  }
  const { error: codesErr } = await db.from("recovery_codes").delete().eq("user_id", userId);
  if (codesErr) throw new Error("recovery_codes_delete_failed");
}
