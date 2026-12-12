"use client";

import { useActionState, useState } from "react";
import { motion, AnimatePresence, useIsPresent, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { Field, FormAlert, FormScope, SubmitButton, Turnstile } from "@/components/forms";
import { spring, fade } from "@/components/motion/tokens";
import { idle } from "@/lib/auth/form-state";
import { sendEmailCode, signInWithPassword, verifyEmailCode } from "./actions";

type Method = "password" | "code";

/**
 * Sign-in with two methods behind a tab control. Interaction #2: the highlight slides to the
 * selected tab (shared layoutId, interruptible spring). Arrow keys move between tabs (A11Y-05).
 */
export function LoginForms({ next, siteKey, linkError }: { next: string; siteKey?: string; linkError?: boolean }) {
  const [method, setMethod] = useState<Method>("password");
  const reduce = useReducedMotion();
  const tabs: { id: Method; label: string }[] = [
    { id: "password", label: "Password" },
    { id: "code", label: "Email me a code" },
  ];

  return (
    <div className="flex flex-col gap-6">
      {linkError && (
        <p role="alert" className="rounded-[var(--r-sm)] border border-danger px-3 py-2 text-danger">
          That link is invalid or has expired. Please request a new one.
        </p>
      )}
      <div role="tablist" aria-label="Sign-in method" className="nest flex gap-1 bg-surface"
        style={{ ["--r-outer" as string]: "14px", ["--pad" as string]: "4px" }}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={method === t.id}
            aria-controls="login-panel"
            tabIndex={method === t.id ? 0 : -1}
            onClick={() => setMethod(t.id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                const nextTab = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]!;
                setMethod(nextTab.id);
                document.getElementById(`tab-${nextTab.id}`)?.focus();
              }
            }}
            className="inner relative min-h-11 flex-1 px-3 font-medium"
          >
            {method === t.id && (
              <motion.span
                layoutId="login-tab-indicator"
                transition={reduce ? fade : spring.ui}
                className="inner absolute inset-0 bg-bg shadow-[var(--e1)]"
                aria-hidden="true"
              />
            )}
            <span className="relative">{t.label}</span>
          </button>
        ))}
      </div>

      {/* One persistent tabpanel; only its content slides (interaction #9). */}
      <div role="tabpanel" id="login-panel" aria-labelledby={`tab-${method}`}>
        <AnimatePresence mode="popLayout" initial={false}>
          <SlidePanel key={method} from={method === "code" ? 1 : -1} reduce={Boolean(reduce)}>
            {method === "password" ? <PasswordForm next={next} siteKey={siteKey} /> : <CodeForms next={next} siteKey={siteKey} />}
          </SlidePanel>
        </AnimatePresence>
      </div>
    </div>
  );
}

/** Content leaving the screen is made inert at once, so keyboard and screen-reader users only ever reach the live form. */
function SlidePanel({ children, from, reduce }: { children: ReactNode; from: 1 | -1; reduce: boolean }) {
  const present = useIsPresent();
  return (
    <motion.div
      inert={!present}
      aria-hidden={!present || undefined}
      initial={reduce ? { opacity: 0 } : { opacity: 0, x: 24 * from }}
      animate={{ opacity: 1, x: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, x: -24 * from }}
      transition={reduce ? fade : spring.ui}
    >
      {children}
    </motion.div>
  );
}

function PasswordForm({ next, siteKey }: { next: string; siteKey?: string }) {
  const [state, action, pending] = useActionState(signInWithPassword, idle);
  const needsCaptcha = state.status === "error" && state.needsCaptcha;
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <FormScope state={state}>
        <FormAlert />
        <input type="hidden" name="next" value={next} />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        {needsCaptcha && <Turnstile siteKey={siteKey} />}
        <SubmitButton pending={pending} pendingText="Signing in…">Sign in</SubmitButton>
        <a href="/reset" className="text-accent underline">Forgot your password?</a>
      </FormScope>
    </form>
  );
}

function CodeForms({ next, siteKey }: { next: string; siteKey?: string }) {
  const [sendState, send, sending] = useActionState(sendEmailCode, idle);
  const [verifyState, verify, verifying] = useActionState(verifyEmailCode, idle);
  const [email, setEmail] = useState("");
  const sent = sendState.status === "ok";

  if (!sent) {
    return (
      <form action={send} className="flex flex-col gap-5" noValidate>
        <FormScope state={sendState}>
          <FormAlert />
          <Field label="Email" name="email" type="email" autoComplete="email" required
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <Turnstile siteKey={siteKey} />
          <SubmitButton pending={sending} pendingText="Sending…">Email me a code</SubmitButton>
        </FormScope>
      </form>
    );
  }
  return (
    <form action={verify} className="flex flex-col gap-5" noValidate>
      <FormScope state={verifyState}>
        {verifyState.status === "idle" && <FormAlert state={sendState} />}
        <FormAlert />
        <input type="hidden" name="email" value={email} />
        <input type="hidden" name="next" value={next} />
        <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}"
          maxLength={6} required />
        <SubmitButton pending={verifying} pendingText="Checking…">Sign in</SubmitButton>
      </FormScope>
    </form>
  );
}
