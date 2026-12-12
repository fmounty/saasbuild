"use client";

import { useActionState, useEffect, useState } from "react";
import { Field, FormAlert, SubmitButton, Turnstile } from "@/components/forms";
import { idle } from "@/lib/auth/form-state";
import type { PolicyResult } from "@/lib/security/password-policy";
import { requestReset, updatePassword } from "./actions";

export function RequestResetForm({ siteKey }: { siteKey?: string }) {
  const [state, action, pending] = useActionState(requestReset, idle);
  if (state.status === "ok") return <FormAlert state={state} />;
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <FormAlert state={state} />
      <Field label="Email" name="email" type="email" autoComplete="email" required state={state} />
      <Turnstile siteKey={siteKey} />
      <SubmitButton pending={pending} pendingText="Sending…">Send reset link</SubmitButton>
    </form>
  );
}

export function NewPasswordForm({ email }: { email?: string }) {
  const [state, action, pending] = useActionState(updatePassword, idle);
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState<PolicyResult | null>(null);
  const policy = password ? checked : null;

  useEffect(() => {
    if (!password) return;
    let live = true;
    import("@/lib/security/password-policy").then(({ checkPassword }) => {
      if (live) setChecked(checkPassword(password, { email }));
    });
    return () => {
      live = false;
    };
  }, [password, email]);

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <FormAlert state={state} />
      {/* Hidden username helps password managers save the new password against the right account */}
      <input type="email" name="username" autoComplete="username" value={email ?? ""} readOnly hidden />
      <Field label="New password" name="password" type="password" autoComplete="new-password" required state={state}
        value={password} onChange={(e) => setPassword(e.target.value)}
        hint={
          <span aria-live="polite">
            {policy
              ? policy.rules.filter((r) => r.id !== "maxLength" || !r.met).map((r) => (
                  <span key={r.id} className={`block ${r.met ? "text-success" : ""}`}>
                    <span aria-hidden="true">{r.met ? "✓ " : "○ "}</span>{r.label}
                    <span className="sr-only">{r.met ? " (met)" : " (not met yet)"}</span>
                  </span>
                ))
              : "At least 12 characters. A few random words works well."}
          </span>
        } />
      <SubmitButton pending={pending} pendingText="Saving…">Save new password</SubmitButton>
    </form>
  );
}
