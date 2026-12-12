import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { RequestResetForm } from "./ResetForms";

export const metadata: Metadata = { title: "Reset your password" };

export default function ResetPage() {
  return (
    <AuthShell title="Reset your password" intro="We'll email you a link to choose a new one." turnstile>
      <RequestResetForm siteKey={process.env.TURNSTILE_SITE_KEY} />
      <p className="mt-6 text-muted"><a href="/login" className="text-accent underline">Back to sign in</a></p>
    </AuthShell>
  );
}
