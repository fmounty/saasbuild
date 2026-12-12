import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { requireUser } from "@/lib/auth/guards";
import { safeNext } from "@/lib/auth/redirect";
import { MfaForms } from "./MfaForms";

export const metadata: Metadata = { title: "Two-factor authentication" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const next = safeNext((await searchParams).next);
  const s = await requireUser({ allowAal1: true, allowMissingMfa: true }).catch(() => redirect("/login"));
  if (s.aal === "aal2") redirect(next);
  return (
    <AuthShell title="Two-factor authentication" intro="One more step to keep your account safe.">
      <MfaForms next={next} />
    </AuthShell>
  );
}
