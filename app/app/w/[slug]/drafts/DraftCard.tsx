"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { FormAlert, FormScope, SubmitButton, TextAreaField } from "@/components/forms";
import { Pressable } from "@/components/motion/Pressable";
import { idle, type FormState } from "@/lib/auth/form-state";
import { approveDraft, discardDraft, saveDraft } from "./actions";

/** Card is r-lg (20px) with 24px padding + 1px border → derived inner radius = max(20−25, 10) = r-sm (§5). */
const INNER = "var(--r-sm)";
const BTN = "min-h-11 rounded-[var(--r-sm)] border border-line px-4 font-medium";

/** After approve/discard the card disappears: announce the result and move focus to the list heading (A11Y-05/13). */
function announceAndRefocus(message: string) {
  const status = document.getElementById("drafts-status");
  if (status) status.textContent = message;
  document.getElementById("pending-h")?.focus();
}

/**
 * One pending draft for an editor: edit the text, approve it, or discard it (two-step, because a discarded
 * draft can't be brought back). Each form has its own FormScope so ids and error focus never collide (A11Y-04).
 * Focus always lands somewhere sensible when the control that had it goes away.
 */
export function DraftCard({ draftId, body, preview, heading }: { draftId: string; body: string; preview: ReactNode; heading: string }) {
  const [editing, setEditing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const editBtn = useRef<HTMLButtonElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const discardBtn = useRef<HTMLButtonElement>(null);
  const confirmBtn = useRef<HTMLButtonElement>(null);
  // Where focus should go after the next render (set by the handler that removed the focused control).
  const focusNext = useRef<"edit" | "textarea" | "discard" | "confirm" | null>(null);

  const [saveState, save, saving] = useActionState(async (prev: FormState, fd: FormData) => {
    const result = await saveDraft(prev, fd);
    if (result.status === "ok") { focusNext.current = "edit"; setEditing(false); }
    return result;
  }, idle);
  const [approveState, approve, approving] = useActionState(async (prev: FormState, fd: FormData) => {
    const result = await approveDraft(prev, fd);
    if (result.status === "ok") announceAndRefocus("Draft approved. It's now in the Approved list.");
    return result;
  }, idle);
  const [discardState, discard, discarding] = useActionState(async (prev: FormState, fd: FormData) => {
    const result = await discardDraft(prev, fd);
    if (result.status === "ok") announceAndRefocus("Draft discarded.");
    return result;
  }, idle);

  useEffect(() => {
    const target = { edit: editBtn, textarea, discard: discardBtn, confirm: confirmBtn }[focusNext.current ?? "edit"];
    if (focusNext.current) target.current?.focus();
    focusNext.current = null;
  }, [editing, confirmDiscard]);

  return (
    <div className="flex flex-col gap-4">
      {editing ? (
        <form action={save} className="flex flex-col gap-3" noValidate>
          <FormScope state={saveState}>
            <FormAlert />
            <input type="hidden" name="draftId" value={draftId} />
            <TextAreaField label={`Draft text for ${heading}`} name="body" required textareaRef={textarea} defaultValue={body}
              rows={6} maxLength={10_000} className="font-mono text-sm"
              hint="Markdown: **bold**, `code` and https links. No images or HTML." />
            <div className="flex flex-wrap gap-3">
              <SubmitButton pending={saving} pendingText="Saving…" radius={INNER}>Save changes</SubmitButton>
              <Pressable type="button" className={BTN} onClick={() => { focusNext.current = "edit"; setEditing(false); }}>Cancel</Pressable>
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
          <Pressable ref={editBtn} type="button" className={BTN} onClick={() => { focusNext.current = "textarea"; setEditing(true); }}>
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
                  <Pressable ref={confirmBtn} type="submit" disabled={discarding} aria-busy={discarding}
                    className="min-h-11 rounded-[var(--r-sm)] border border-danger px-4 font-medium text-danger">
                    {discarding ? "Discarding…" : "Yes, discard it"}
                  </Pressable>
                  <Pressable type="button" className={BTN} onClick={() => { focusNext.current = "discard"; setConfirmDiscard(false); }}>
                    Keep it
                  </Pressable>
                </div>
              ) : (
                <Pressable ref={discardBtn} type="button" className={BTN} onClick={() => { focusNext.current = "confirm"; setConfirmDiscard(true); }}>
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
