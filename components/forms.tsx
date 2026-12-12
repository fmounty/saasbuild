"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Pressable } from "@/components/motion/Pressable";
import type { FormState } from "@/lib/auth/form-state";

/** A11Y-04: one place for labelled fields, linked errors and the announced form alert. */

export const FORM_ERROR_ID = "form-error";

export function FormAlert({ state }: { state: FormState }) {
  if (state.status === "error" || state.status === "busy") {
    return (
      <p id={FORM_ERROR_ID} role="alert" className="rounded-[var(--r-sm)] border border-danger px-3 py-2 text-danger">
        {state.status === "error" ? state.message : `Too many attempts. Please try again in ${state.retryAfter} seconds.`}
      </p>
    );
  }
  if (state.status === "ok" && state.message) {
    return (
      <p role="status" className="rounded-[var(--r-sm)] bg-surface px-3 py-2">
        {state.message}
      </p>
    );
  }
  return null;
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  name: string;
  state?: FormState;
  hint?: ReactNode;
};

export function Field({ label, name, state, hint, className, ...input }: FieldProps) {
  const id = useId();
  const hintId = useId();
  const invalid = state?.status === "error" && state.field === name;
  const describedBy = [hint ? hintId : null, invalid ? FORM_ERROR_ID : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        name={name}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-required={input.required || undefined}
        className={`min-h-11 rounded-[var(--r-sm)] border border-line bg-bg px-3 ${className ?? ""}`}
        {...input}
      />
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function SubmitButton({ pending, children, pendingText }: { pending: boolean; children: ReactNode; pendingText: string }) {
  return (
    <Pressable
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="min-h-11 rounded-[var(--r-md)] bg-accent px-4 font-medium text-accent-fg disabled:opacity-60"
    >
      {pending ? pendingText : children}
    </Pressable>
  );
}

export function Turnstile({ siteKey }: { siteKey?: string }) {
  if (!siteKey) return null;
  return <div className="cf-turnstile" data-sitekey={siteKey} data-appearance="interaction-only" />;
}
