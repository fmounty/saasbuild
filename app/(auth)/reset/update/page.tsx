import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { requirePageUser } from "@/lib/auth/page-guards";
import { NewPasswordForm } from "../ResetForms";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function UpdatePasswordPage() {
  const s = await requirePageUser("/reset/update"); // aal2 enforced when TOTP is on (LOG-43)
  return (
    <AuthShell title="Choose a new password" intro="Other devices will be signed out when you save.">
      <NewPasswordForm email={s.email} />
    </AuthShell>
  );
}
