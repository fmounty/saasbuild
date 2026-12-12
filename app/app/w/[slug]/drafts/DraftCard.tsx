"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import { FormAlert, FormScope, SubmitButton } from "@/components/forms";
import { Pressable } from "@/components/motion/Pressable";
import { idle, type FormState } from "@/lib/auth/form-state";
import { approveDraft, discardDraft, saveDraft } from "./actions";

/** Card is r-lg (20px) with 24px padding + 1px border → derived inner radius = max(20−25, 10) = r-sm (§5). */
const INNER = "var(--r-sm)";

/**
 * One pending draft for an editor: edit the text, approve it, or discard it (two-step, because a discarded
 * draft can't be brought back). Each form has its own FormScope so ids and error focus never collide (A11Y-04).
 */
export function DraftCard({ draftId, body, preview, heading }: { draftId: string; body: string; preview: ReactNode; heading: string }) {
  const [editing, setEditing] = useState(false);
  const [saveState, save, saving] = useActionState(async (prev: FormState, fd: FormData) => {
    const result = await saveDraft(prev, fd);
    if (result.status === "ok") setEditing(false); // back to the preview once it's saved
    return result;
  }, idle);
  const [approveState, approve, approving] = useActionState(approveDraft, idle);
  const [discardState, discard, discarding] = useActionState(discardDraft, idle);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const textId = useId();
  const hintId = useId();

  return (
    <div className="flex flex-col gap-4">
      {editing ? (
        <form action={save} className="flex flex-col gap-3" noValidate>
          <FormScope state={saveState}>
            <FormAlert />
            <input type="hidden" name="draftId" value={draftId} />
            <label htmlFor={textId} className="font-medium">Draft text for {heading}</label>
            <textarea id={textId} name="body" defaultValue={body} rows={6} maxLength={10_000} required aria-describedby={hintId}
              className="rounded-[var(--r-sm)] border border-line bg-bg p-3 font-mono text-sm" />
            <p id={hintId} className="text-sm text-muted">Markdown: **bold**, `code` and https links. No images or HTML.</p>
            <div className="flex flex-wrap gap-3">
              <SubmitButton pending={saving} pendingText="Saving…" radius={INNER}>Save changes</SubmitButton>
              <Pressable type="button" onClick={() => setEditing(false)}
                className="min-h-11 rounded-[var(--r-sm)] border border-line px-4 font-medium">
                Cancel
              </Pressable>
            </div>
          </FormScope>
        </form>
      ) : (
        <>
          <div>{preview}</div>
          {saveState.status === "ok" && <FormAlert state={saveState} />}
        </>
      )}

      {!editing && (
        <div className="flex flex-wrap items-start gap-3">
          <Pressable type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-[var(--r-sm)] border border-line px-4 font-medium">
            Edit
          </Pressable>
          <form action={approve} className="flex flex-col gap-2" noValidate>
            <FormScope state={approveState}>
              <input type="hidden" name="draftId" value={draftId} />
              <SubmitButton pending={approving} pendingText="Approving…" radius={INNER}>Approve</SubmitButton>
              <FormAlert />
            </FormScope>
          </form>
          <form action={discard} className="flex flex-col gap-2" noValidate>
            <FormScope state={discardState}>
              <input type="hidden" name="draftId" value={draftId} />
              {confirmDiscard ? (
                <div className="flex flex-wrap gap-2">
                  <Pressable type="submit" disabled={discarding} aria-busy={discarding}
                    className="min-h-11 rounded-[var(--r-sm)] border border-danger px-4 font-medium text-danger">
                    {discarding ? "Discarding…" : "Yes, discard it"}
                  </Pressable>
                  <Pressable type="button" onClick={() => setConfirmDiscard(false)}
                    className="min-h-11 rounded-[var(--r-sm)] border border-line px-4 font-medium">
                    Keep it
                  </Pressable>
                </div>
              ) : (
                <Pressable type="button" onClick={() => setConfirmDiscard(true)}
                  className="min-h-11 rounded-[var(--r-sm)] border border-line px-4 font-medium">
                  Discard
                </Pressable>
              )}
              <FormAlert />
            </FormScope>
          </form>
        </div>
      )}
    </div>
  );
}
