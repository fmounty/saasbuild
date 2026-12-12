"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { busy, fail, type FormState } from "@/lib/auth/form-state";
import { limit, retryAfterSeconds } from "@/lib/security/ratelimit";
import { slugProblem } from "@/lib/workspaces/slug";

const Input = z.strictObject({
  name: z.string().trim().min(1, "Give your workspace a name.").max(80, "Keep the name under 80 characters."),
  slug: z.string().trim().toLowerCase(),
});

/**
 * Creates a workspace through the create_workspace RPC (atomic: workspace + owner membership + audit row,
 * RLS-tested in pgTAP, reserved slugs enforced by a DB CHECK). The caller becomes owner, so if they have no 2FA yet, the next page load sends them
 * to set it up (LOG-31) and then back to the workspace.
 */
export async function createWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await requireUser();
  const parsed = Input.safeParse({ name: formData.get("name") ?? "", slug: formData.get("slug") ?? "" });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.", String(parsed.error.issues[0]?.path[0] ?? ""));
  const problem = slugProblem(parsed.data.slug);
  if (problem) return fail(problem, "slug");
  // SEC-16: own bucket (not sensitive:user), counted only for valid attempts, so typos can't lock an owner out of 2FA setup.
  const rl = await limit("workspace:create", s.userId);
  if (!rl.success) return busy(retryAfterSeconds(rl));

  const { data, error } = await s.supabase.rpc("create_workspace", { p_name: parsed.data.name, p_slug: parsed.data.slug });
  if (error) {
    if (error.code === "23505") return fail("That address is already taken. Please choose another.", "slug");
    if (error.message?.includes("workspace limit")) return fail("You can own up to 5 workspaces.");
    if (error.code === "23514" && error.message?.includes("workspaces_slug_not_reserved"))
      return fail("That address is reserved. Please choose another.", "slug");
    if (error.code === "23514") return fail("Use 3–40 lowercase letters, numbers or hyphens.", "slug");
    console.error("[workspaces] create failed", error.code);
    return fail("Couldn't create the workspace. Please try again.");
  }
  // The RPC writes the workspace.create audit row in the same transaction (SEC-35), so nothing to add here.
  void data;
  redirect(`/app/w/${parsed.data.slug}`);
}
