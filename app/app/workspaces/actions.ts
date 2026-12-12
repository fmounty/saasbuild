"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { busy, fail, type FormState } from "@/lib/auth/form-state";
import { limit, retryAfterSeconds } from "@/lib/security/ratelimit";
import { slugProblem } from "@/lib/workspaces/slug";
import { audit } from "@/lib/audit";

const Input = z.object({
  name: z.string().trim().min(1, "Give your workspace a name.").max(80, "Keep the name under 80 characters."),
  slug: z.string().trim().toLowerCase(),
});

/**
 * Creates a workspace through the create_workspace RPC (atomic: workspace + owner membership + audit row,
 * RLS-tested in pgTAP). The caller becomes owner, so if they have no 2FA yet, the next page load sends them
 * to set it up (LOG-31) and then back to the workspace.
 */
export async function createWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await requireUser();
  const rl = await limit("sensitive:user", s.userId); // SEC-16: creating workspaces is a sensitive change
  if (!rl.success) return busy(retryAfterSeconds(rl));

  const parsed = Input.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.", String(parsed.error.issues[0]?.path[0] ?? ""));
  const problem = slugProblem(parsed.data.slug);
  if (problem) return fail(problem, "slug");

  const { data, error } = await s.supabase.rpc("create_workspace", { p_name: parsed.data.name, p_slug: parsed.data.slug });
  if (error) {
    if (error.code === "23505") return fail("That address is already taken. Please choose another.", "slug");
    if (error.message?.includes("workspace limit")) return fail("You can own up to 5 workspaces.");
    console.error("[workspaces] create failed", error.code);
    return fail("Couldn't create the workspace. Please try again.");
  }
  await audit("workspace.created", { actorId: s.userId, workspaceId: String(data) });
  redirect(`/app/w/${parsed.data.slug}`);
}
