import "server-only";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, hashIp } from "@/lib/security/request-context";

/** SEC-35: append-only audit trail. Never throws: a failed audit write is logged, not user-facing. */
export async function audit(action: string, opts: { actorId?: string | null; workspaceId?: string; target?: string } = {}) {
  if (!env().SUPABASE_SECRET_KEY) return;
  try {
    const ip_hash = await hashIp(await clientIp());
    const { error } = await createAdminClient().from("audit_log").insert({
      action,
      actor_id: opts.actorId ?? null,
      workspace_id: opts.workspaceId ?? null,
      target: opts.target ?? null,
      ip_hash,
    });
    if (error) console.error("[audit] insert failed", error.code);
  } catch (e) {
    console.error("[audit] failed", e instanceof Error ? e.name : e);
  }
}
