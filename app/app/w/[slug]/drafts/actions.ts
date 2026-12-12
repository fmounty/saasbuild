"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership, requireUser } from "@/lib/auth/guards";
import { busy, fail, type FormState } from "@/lib/auth/form-state";
import { AuthzError } from "@/lib/auth/roles";
import { limit, retryAfterSeconds } from "@/lib/security/ratelimit";

/**
 * Draft review actions (SEC-51: a person approves every word). Order: requireUser → validate → rate limit →
 * look the draft up through RLS (members only) → requireMembership(editor) → act. The database enforces the
 * same rules again (RLS, column grant, RPC role checks, aal2 when the user has 2FA), so these checks are the
 * friendly layer, not the only one.
 */
const Id = z.uuid();
const SaveInput = z.strictObject({
  draftId: Id,
  body: z.string().trim().min(1, "A draft can't be empty.").max(10_000, "Keep the draft under 10,000 characters."),
});
const ActInput = z.strictObject({ draftId: Id });

type Draft = { id: string; workspace_id: string; status: "draft" | "approved" | "discarded" };

type Session = Awaited<ReturnType<typeof requireUser>>;

async function loadEditableDraft(session: Session, draftId: string): Promise<{ draft: Draft } | FormState> {
  const { data: draft, error } = await session.supabase
    .from("drafts")
    .select("id, workspace_id, status")
    .eq("id", draftId)
    .maybeSingle<Draft>();
  if (error) return fail("Couldn't load that draft. Please try again.");
  if (!draft) return fail("That draft doesn't exist or you can't see it.");
  try {
    await requireMembership(draft.workspace_id, "editor");
  } catch (e) {
    if (e instanceof AuthzError && e.code === "forbidden") return fail("Only editors and owners can change drafts.");
    throw e;
  }
  if (draft.status !== "draft") return fail("This draft has already been approved or discarded, so it can't be changed.");
  const ws = await limit("app:workspace", draft.workspace_id); // SEC-16: 600/min per workspace
  if (!ws.success) return busy(retryAfterSeconds(ws));
  return { draft };
}

const limited = async (userId: string) => {
  const rl = await limit("app:user", userId); // SEC-16
  return rl.success ? null : busy(retryAfterSeconds(rl));
};

export async function saveDraft(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await requireUser();
  const parsed = SaveInput.safeParse({ draftId: formData.get("draftId") ?? "", body: formData.get("body") ?? "" });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the draft.", "body");
  const tooFast = await limited(s.userId);
  if (tooFast) return tooFast;

  const loaded = await loadEditableDraft(s, parsed.data.draftId);
  if ("status" in loaded) return loaded;

  // RLS can turn an update into a silent 0-row no-op (e.g. someone approved it a moment ago). Ask for the row back.
  const { data, error } = await s.supabase
    .from("drafts")
    .update({ body_md: parsed.data.body })
    .eq("id", parsed.data.draftId)
    .select("id");
  if (error) return fail("Couldn't save the draft. Please try again.");
  if (!data?.length) return fail("Your changes weren't saved. The draft may have just been approved or discarded. Reload the page to check.");
  revalidatePath("/app/w/[slug]/drafts", "page");
  return { status: "ok", message: "Draft saved." };
}

async function runRpc(name: "approve_draft" | "discard_draft", formData: FormData, done: string): Promise<FormState> {
  const s = await requireUser();
  const parsed = ActInput.safeParse({ draftId: formData.get("draftId") ?? "" });
  if (!parsed.success) return fail("That draft couldn't be found.");
  const tooFast = await limited(s.userId);
  if (tooFast) return tooFast;

  const loaded = await loadEditableDraft(s, parsed.data.draftId);
  if ("status" in loaded) return loaded;

  const { error } = await s.supabase.rpc(name, { p_draft_id: parsed.data.draftId });
  if (error) {
    if (error.code === "42501" && error.message?.includes("mfa")) return fail("Finish signing in with two-factor authentication first.");
    if (error.code === "42501") return fail("This draft can't be changed any more. Reload the page to see its current state.");
    console.error(`[drafts] ${name} failed`, error.code); // no draft text in logs (SEC-53)
    return fail("Something went wrong. Please try again.");
  }
  revalidatePath("/app/w/[slug]/drafts", "page");
  return { status: "ok", message: done };
}

export async function approveDraft(_prev: FormState, formData: FormData): Promise<FormState> {
  return runRpc("approve_draft", formData, "Draft approved.");
}

export async function discardDraft(_prev: FormState, formData: FormData): Promise<FormState> {
  return runRpc("discard_draft", formData, "Draft discarded.");
}
