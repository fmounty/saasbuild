"use client";

import { useActionState, useState } from "react";
import { Field, FormAlert, FormScope, SubmitButton } from "@/components/forms";
import { idle } from "@/lib/auth/form-state";
import { slugify } from "@/lib/workspaces/slug";
import { createWorkspace } from "./actions";

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspace, idle);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const shownSlug = slugTouched ? slug : slugify(name);

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <FormScope state={state}>
        <FormAlert />
        <Field label="Workspace name" name="name" required maxLength={80} autoComplete="organization"
          value={name} onChange={(e) => setName(e.target.value)} hint="Usually your company or product name." />
        <Field label="Address" name="slug" required maxLength={40} autoComplete="off" spellCheck={false} autoCapitalize="none"
          value={shownSlug} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }}
          hint={<>Your workspace address: <span className="font-mono">/app/w/{shownSlug || "your-workspace"}</span></>} />
        <SubmitButton pending={pending} pendingText="Creating…">Create workspace</SubmitButton>
      </FormScope>
    </form>
  );
}
