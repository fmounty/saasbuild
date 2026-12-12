"use client";

import { createContext, useContext, useEffect, useId, useRef, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { Pressable } from "@/components/motion/Pressable";
import type { FormState } from "@/lib/auth/form-state";

/**
 * A11Y-04 in one place. Wrap each form's contents in <FormScope state={…}>:
 * - every form gets its own error id (no duplicates when several forms share a page)
 * - the error summary is focused when it appears, so it's announced and keyboard users land on it
 * - a field-specific error marks that field invalid; a form-wide error is linked to every field
 * - required fields say "(required)" in text, not only to screen readers
 */
type Scope = { errorId: string; state: FormState };
const ScopeCtx = createContext<Scope | null>(null);

export function FormScope({ state, children }: { state: FormState; children: ReactNode }) {
  const errorId = useId();
  return <ScopeCtx.Provider value={{ errorId, state }}>{children}</ScopeCtx.Provider>;
}

const IDLE: FormState = { status: "idle" };
const isError = (s?: FormState) => s?.status === "error" || s?.status === "busy";

export function FormAlert({ state: own }: { state?: FormState }) {
  const scope = useContext(ScopeCtx);
  const fallbackId = useId();
  const state = own ?? scope?.state ?? IDLE;
  const id = scope && (!own || own === scope.state) ? scope.errorId : fallbackId;
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (isError(state)) ref.current?.focus();
  }, [state]);

  if (state.status === "error" || state.status === "busy") {
    return (
      <p ref={ref} id={id} role="alert" tabIndex={-1}
        className="rounded-[var(--r-sm)] border border-danger px-3 py-2 text-danger">
        {state.status === "error" ? state.message : `Too many attempts. Please try again in ${state.retryAfter} seconds.`}
      </p>
    );
  }
  if (state.status === "ok" && state.message) {
    return <p role="status" className="rounded-[var(--r-sm)] bg-surface px-3 py-2">{state.message}</p>;
  }
  return null;
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  name: string;
  hint?: ReactNode;
};

export function Field({ label, name, hint, className, required, ...input }: FieldProps) {
  const scope = useContext(ScopeCtx);
  const id = useId();
  const hintId = useId();
  const st = scope?.state;
  const fieldError = st?.status === "error" && st.field === name;
  const formError = isError(st) && !(st?.status === "error" && st.field);
  const describedBy = [hint ? hintId : null, fieldError || formError ? scope?.errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
        {required && <span className="font-normal text-muted"> (required)</span>}
      </label>
      <input
        id={id}
        name={name}
        required={required}
        aria-invalid={fieldError || undefined}
        aria-describedby={describedBy}
        className={`min-h-11 rounded-[var(--r-sm)] border border-line bg-bg px-3 ${className ?? ""}`}
        {...input}
      />
      {hint && <p id={hintId} className="text-sm text-muted">{hint}</p>}
    </div>
  );
}

/** Multi-line twin of <Field>: same label, "(required)", hint and error wiring (A11Y-04). */
export function TextAreaField({ label, name, hint, required, textareaRef, className, ...rest }:
  TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; name: string; hint?: ReactNode; textareaRef?: Ref<HTMLTextAreaElement> }) {
  const scope = useContext(ScopeCtx);
  const id = useId();
  const hintId = useId();
  const st = scope?.state;
  const fieldError = st?.status === "error" && st.field === name;
  const formError = isError(st) && !(st?.status === "error" && st.field);
  const describedBy = [hint ? hintId : null, fieldError || formError ? scope?.errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
        {required && <span className="font-normal text-muted"> (required)</span>}
      </label>
      <textarea ref={textareaRef} id={id} name={name} required={required} aria-invalid={fieldError || undefined}
        aria-describedby={describedBy} className={`rounded-[var(--r-sm)] border border-line bg-bg p-3 ${className ?? ""}`} {...rest} />
      {hint && <p id={hintId} className="text-sm text-muted">{hint}</p>}
    </div>
  );
}

/** `radius`: pass the derived inner radius when the button sits inside a padded card (DESIGN_SPEC §5). */
export function SubmitButton({ pending, children, pendingText, radius = "var(--r-md)" }: {
  pending: boolean; children: ReactNode; pendingText: string; radius?: string;
}) {
  return (
    <Pressable type="submit" disabled={pending} aria-busy={pending} style={{ borderRadius: radius }}
      className="min-h-11 bg-accent px-4 font-medium text-accent-fg disabled:opacity-60">
      {pending ? pendingText : children}
    </Pressable>
  );
}

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

/**
 * Explicitly rendered Turnstile widget (the script loads with ?render=explicit). Implicit mode only
 * scans the page once at load, so widgets that appear later (after 3 failed sign-ins, or on the email
 * code tab) would never render. The widget adds a hidden `cf-turnstile-response` input to the form.
 */
export function Turnstile({ siteKey }: { siteKey?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!siteKey) return;
    let widgetId: string | undefined;
    let tries = 0;
    const mount = () => {
      const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      if (api && ref.current) {
        widgetId = api.render(ref.current, { sitekey: siteKey, appearance: "interaction-only" });
      } else if (tries++ < 100) {
        timer = window.setTimeout(mount, 100); // script still loading
      }
    };
    let timer = window.setTimeout(mount, 0);
    return () => {
      window.clearTimeout(timer);
      const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      if (widgetId && api) api.remove(widgetId);
    };
  }, [siteKey]);
  if (!siteKey) return null;
  return <div ref={ref} className="cf-turnstile" />;
}
