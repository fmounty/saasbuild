"use client";

import { useActionState, useState } from "react";
import { Field, FormAlert, SubmitButton } from "@/components/forms";
import { idle } from "@/lib/auth/form-state";
import { redeemRecoveryCode, verifyTotp } from "./actions";

export function MfaForms({ next }: { next: string }) {
  const [totpState, totp, verifying] = useActionState(verifyTotp, idle);
  const [recState, recover, recovering] = useActionState(redeemRecoveryCode, idle);
  const [showRecovery, setShowRecovery] = useState(false);

  return (
    <div className="flex flex-col gap-8">
      <form action={totp} className="flex flex-col gap-5" noValidate>
        <FormAlert state={totpState} />
        <input type="hidden" name="next" value={next} />
        <Field label="Authentication code" name="code" inputMode="numeric" autoComplete="one-time-code"
          pattern="\d{6}" maxLength={6} required autoFocus state={totpState}
          hint="Open your authenticator app and enter the 6-digit code for Mergeletter." />
        <SubmitButton pending={verifying} pendingText="Checking…">Verify</SubmitButton>
      </form>

      <div>
        <button type="button" className="text-accent underline" aria-expanded={showRecovery}
          aria-controls="recovery-form" onClick={() => setShowRecovery((v) => !v)}>
          Lost your device? Use a recovery code
        </button>
        {showRecovery && (
          <form id="recovery-form" action={recover} className="mt-4 flex flex-col gap-5" noValidate>
            <FormAlert state={recState} />
            <Field label="Recovery code" name="recovery_code" autoComplete="one-time-code" autoCapitalize="characters"
              spellCheck={false} required state={recState}
              hint="Each code works once. Afterwards you'll set up your authenticator again." />
            <SubmitButton pending={recovering} pendingText="Checking…">Use recovery code</SubmitButton>
          </form>
        )}
      </div>
    </div>
  );
}
