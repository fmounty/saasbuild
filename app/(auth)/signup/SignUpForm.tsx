"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Pressable } from "@/components/motion/Pressable";
import type { PolicyResult } from "@/lib/security/password-policy";
import { signUp, type SignUpState } from "./actions";

const initial: SignUpState = { status: "idle" };

/**
 * Sign-up form. A11Y-04: visible labels, errors in text linked via aria-describedby, live checklist
 * announced politely, correct autocomplete tokens, paste allowed (LOG-15).
 * The policy check runs here for instant feedback; the Server Action enforces the same module.
 */
export function SignUpForm({ turnstileSiteKey }: { turnstileSiteKey?: string }) {
  const [state, action, pending] = useActionState(signUp, initial);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [checked, setPolicy] = useState<PolicyResult | null>(null);
  const policy = password ? checked : null;
  const ids = { email: useId(), pw: useId(), pwHelp: useId(), err: useId(), terms: useId() };
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.status === "error" || state.status === "busy") alertRef.current?.focus(); // A11Y-04
  }, [state]);

  // The strength dictionary is large; load it only once someone starts typing a password.
  useEffect(() => {
    if (!password) return;
    let live = true;
    import("@/lib/security/password-policy").then(({ checkPassword }) => {
      if (live) setPolicy(checkPassword(password, { email }));
    });
    return () => {
      live = false;
    };
  }, [password, email]);

  if (state.status === "sent") {
    return (
      <div role="status" className="rounded-[var(--r-lg)] bg-surface p-6">
        <h2 className="text-lg font-semibold">Check your inbox</h2>
        <p className="mt-2 text-muted">
          If <strong className="text-fg">{email}</strong> can be used for a new account, we&apos;ve sent a link to
          confirm it. The link expires in 30 minutes.
        </p>
      </div>
    );
  }

  const error = state.status === "error" ? state : null;
  const fieldError = (f: string) => (error?.field === f ? ids.err : undefined);

  return (
    <form action={action} noValidate className="flex flex-col gap-5" aria-describedby={error ? ids.err : undefined}>
      {(error || state.status === "busy") && (
        <p ref={alertRef} tabIndex={-1} id={ids.err} role="alert" className="rounded-[var(--r-sm)] border border-danger px-3 py-2 text-danger">
          {error ? error.message : `We're busy right now. Please try again in ${state.status === "busy" ? state.retryAfter : 30} seconds.`}
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.email} className="font-medium">Work email <span className="font-normal text-muted">(required)</span></label>
        <input
          id={ids.email}
          name="email"
          type="email"
          autoComplete="email"
          required
          aria-required="true"
          aria-invalid={error?.field === "email" || undefined}
          aria-describedby={fieldError("email")}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="min-h-11 rounded-[var(--r-sm)] border border-line bg-bg px-3"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.pw} className="font-medium">Password <span className="font-normal text-muted">(required)</span></label>
        <div className="flex gap-2">
          <input
            id={ids.pw}
            name="password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            aria-required="true"
            aria-invalid={error?.field === "password" || undefined}
            aria-describedby={[ids.pwHelp, fieldError("password")].filter(Boolean).join(" ")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-11 flex-1 rounded-[var(--r-sm)] border border-line bg-bg px-3"
          />
          <Pressable
            onClick={() => setShow((s) => !s)}
            aria-pressed={show}
            aria-controls={ids.pw}
            className="min-h-11 min-w-16 rounded-[var(--r-sm)] border border-line px-3"
          >
            {show ? "Hide" : "Show"}
          </Pressable>
        </div>
        <ul id={ids.pwHelp} aria-live="polite" className="mt-1 flex flex-col gap-1 text-sm">
          {(policy?.rules ?? []).filter((r) => r.id !== "maxLength" || !r.met).map((r) => (
            <li key={r.id} className={r.met ? "text-success" : "text-muted"}>
              <span aria-hidden="true">{r.met ? "✓ " : "○ "}</span>
              {r.label}
              <span className="sr-only">{r.met ? " (met)" : " (not met yet)"}</span>
            </li>
          ))}
          {!policy && <li className="text-muted">Use at least 12 characters. A few random words works well.</li>}
        </ul>
      </div>

      <div className="flex items-start gap-3">
        <input id={ids.terms} name="terms" type="checkbox" required aria-required="true"
          aria-invalid={error?.field === "terms" || undefined} aria-describedby={fieldError("terms")}
          className="mt-1 size-5" />
        <label htmlFor={ids.terms}>
          I agree to the <a href="/terms" className="underline">Terms of Service</a> and have read the{" "}
          <a href="/privacy" className="underline">Privacy Policy</a>. <span className="font-normal text-muted">(required)</span>
        </label>
      </div>

      <div className="flex items-start gap-3">
        <input id="marketing" name="marketing" type="checkbox" className="mt-1 size-5" />
        <label htmlFor="marketing">Send me occasional product news. Unsubscribe any time. (Optional)</label>
      </div>

      {turnstileSiteKey && (
        <div className="cf-turnstile" data-sitekey={turnstileSiteKey} data-appearance="interaction-only" />
      )}

      <Pressable
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className="min-h-11 rounded-[var(--r-md)] bg-accent px-4 font-medium text-accent-fg disabled:opacity-60"
      >
        {pending ? "Creating account…" : "Create account"}
      </Pressable>
    </form>
  );
}
