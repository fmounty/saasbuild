"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Field, FormAlert, FormScope, SubmitButton } from "@/components/forms";
import { Pressable } from "@/components/motion/Pressable";
import { idle, type FormState } from "@/lib/auth/form-state";
import {
  confirmEnrolment, regenerateRecoveryCodes, removeFactor, startEnrolment, type EnrolState,
} from "./actions";

type Factor = { id: string; name: string; created: string };

export function SecurityPanel({ factors, remaining, reenrol, required = false, returnTo }: {
  factors: Factor[]; remaining: number; reenrol: boolean; required?: boolean; returnTo?: string;
}) {
  const [flow, setFlow] = useState<EnrolState>(idle);
  const [pending, start] = useTransition();
  const [confirmState, confirm, confirming] = useActionState(confirmEnrolment, idle as EnrolState);
  // Freshly regenerated codes always win: the old set is already invalid (LOG-32).
  const current = flow.status === "codes" ? flow
    : confirmState.status === "codes" || confirmState.status === "error" ? confirmState : flow;

  const [confirmRegen, setConfirmRegen] = useState(false);
  // A11Y-05/13: when the panel swaps content, move focus to the new heading so nobody is left on a removed button.
  const enrolHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (flow.status === "enrolling") enrolHeading.current?.focus();
  }, [flow.status]);

  const regenButton = useRef<HTMLButtonElement>(null);
  const [regenCancelled, setRegenCancelled] = useState(0);
  useEffect(() => {
    if (regenCancelled) regenButton.current?.focus(); // A11Y-05: Cancel returns focus to where you were
  }, [regenCancelled]);

  if (current.status === "codes") return <RecoveryCodes codes={current.codes} returnTo={returnTo} />;

  return (
    <div className="flex flex-col gap-8">
      {required && !reenrol && (
        <p role="alert" className="rounded-[var(--r-sm)] border border-danger px-3 py-2 text-danger">
          As a workspace owner or admin, you need two-factor authentication. Set up an authenticator app to continue.
        </p>
      )}
      {reenrol && (
        <p role="alert" className="rounded-[var(--r-sm)] border border-danger px-3 py-2 text-danger">
          You used a recovery code, so your old authenticator was removed. Set up a new one now.
        </p>
      )}

      <section aria-labelledby="factors-h" className="flex flex-col gap-3">
        <h2 id="factors-h" className="text-xl font-semibold">Authenticator apps</h2>
        {factors.length === 0 ? (
          <p className="text-muted">Two-factor authentication is <strong className="text-fg">off</strong>.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {factors.map((f) => <FactorRow key={f.id} factor={f} />)}
          </ul>
        )}
        {factors.length > 0 && (
          <p className="text-muted">
            <span className="tabular">{remaining}</span> of 10 recovery codes left.{" "}
            {!confirmRegen ? (
              <button ref={regenButton} className="text-accent underline" onClick={() => setConfirmRegen(true)}>
                Get new recovery codes
              </button>
            ) : (
              <span role="group" aria-label="Confirm new recovery codes">
                Your current codes will stop working.{" "}
                <button className="text-accent underline" disabled={pending} autoFocus
                  onClick={() => start(async () => setFlow(await regenerateRecoveryCodes()))}>
                  Replace my codes
                </button>{" "}
                <button className="underline" onClick={() => { setConfirmRegen(false); setRegenCancelled((n) => n + 1); }}>Cancel</button>
              </span>
            )}
          </p>
        )}
      </section>

      {flow.status === "enrolling" ? (
        <section aria-labelledby="enrol-h" className="flex flex-col gap-4 rounded-[var(--r-lg)] bg-surface p-6">
          <h2 id="enrol-h" ref={enrolHeading} tabIndex={-1} className="text-xl font-semibold">Scan this QR code</h2>
          <ol className="list-decimal pl-5 text-muted">
            <li>Open an authenticator app (1Password, Google Authenticator, Authy, …).</li>
            <li>Scan the code, or type the setup key below.</li>
            <li>Enter the 6-digit code it shows.</li>
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL SVG from Supabase, nothing to optimise */}
          <img
            src={flow.qr.startsWith("data:") ? flow.qr : `data:image/svg+xml;utf-8,${encodeURIComponent(flow.qr)}`}
            alt="QR code for adding Mergeletter to your authenticator app. Use the setup key below if you can't scan it."
            width={180} height={180} className="rounded-[var(--r-sm)] bg-white p-2"
          />
          <p>
            Setup key: <code className="break-all rounded bg-bg px-1.5 py-0.5 font-mono">{flow.secret}</code>
          </p>
          <form action={confirm} className="flex flex-col gap-4" noValidate>
            <FormScope state={confirmState as FormState}>
              <FormAlert />
              <input type="hidden" name="factorId" value={flow.factorId} />
              <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}"
                maxLength={6} required />
              <SubmitButton pending={confirming} pendingText="Checking…">Turn on two-factor authentication</SubmitButton>
            </FormScope>
          </form>
        </section>
      ) : (
        factors.length < 2 && (
          <div className="flex flex-col gap-3">
            <FormAlert state={flow as FormState} />
            <Pressable disabled={pending} onClick={() => start(async () => setFlow(await startEnrolment()))}
              className="min-h-11 self-start rounded-[var(--r-md)] bg-accent px-4 font-medium text-accent-fg disabled:opacity-60">
              {factors.length === 0 ? "Set up an authenticator app" : "Add a backup authenticator"}
            </Pressable>
          </div>
        )
      )}
    </div>
  );
}

function FactorRow({ factor }: { factor: Factor }) {
  const [state, action, pending] = useActionState(removeFactor, idle);
  return (
    <li className="flex flex-col gap-2 rounded-[var(--r-md)] border border-line p-4">
      <div className="flex items-center justify-between gap-4">
        <span>{factor.name} <span className="text-muted">· added {factor.created}</span></span>
        <form action={action}>
          <input type="hidden" name="factorId" value={factor.id} />
          <Pressable type="submit" disabled={pending} aria-label={`Remove ${factor.name}`}
            className="min-h-11 rounded-[var(--r-sm)] border border-line px-3 text-danger">
            Remove
          </Pressable>
        </form>
      </div>
      <FormAlert state={state} />
    </li>
  );
}

/** Shown exactly once (LOG-32). The user must confirm they've saved them before moving on. */
function RecoveryCodes({ codes, returnTo }: { codes: string[]; returnTo?: string }) {
  const [saved, setSaved] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const text = `Mergeletter recovery codes (each works once)\n\n${codes.join("\n")}\n`;
  return (
    <section aria-labelledby="codes-h" className="flex flex-col gap-4 rounded-[var(--r-lg)] bg-surface p-6">
      <h2 id="codes-h" ref={heading} tabIndex={-1} className="text-xl font-semibold">Save your recovery codes</h2>
      <p className="text-muted">
        If you lose your phone, each code lets you sign in once. We won&apos;t show them again. Keep them in a password manager.
      </p>
      <ul className="grid grid-cols-2 gap-2 font-mono tabular" aria-label="Recovery codes">
        {codes.map((c) => <li key={c} className="rounded-[var(--r-xs)] bg-bg px-2 py-1">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Pressable onClick={() => navigator.clipboard.writeText(text)} className="min-h-11 rounded-[var(--r-sm)] border border-line px-3">
          Copy codes
        </Pressable>
        <a download="mergeletter-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}
          className="inline-flex min-h-11 items-center rounded-[var(--r-sm)] border border-line px-3">
          Download .txt
        </a>
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-5" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I&apos;ve saved these codes somewhere safe.
      </label>
      <a href={returnTo ?? "/app/settings/security"} aria-disabled={!saved}
        className={`inline-flex min-h-11 items-center self-start rounded-[var(--r-md)] bg-accent px-4 font-medium text-accent-fg ${saved ? "" : "pointer-events-none opacity-60"}`}
        tabIndex={saved ? 0 : -1}>
        {returnTo ? "Continue" : "Done"}
      </a>
    </section>
  );
}
