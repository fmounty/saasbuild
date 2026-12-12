import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/page-guards";
import { mustKeepMfa, remainingRecoveryCodes } from "@/lib/auth/mfa";
import { safeNext } from "@/lib/auth/redirect";
import { SecurityPanel } from "./SecurityPanel";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requirePageUser("/app/settings/security", { allowMissingMfa: true });
  const { data } = await s.supabase.auth.mfa.listFactors();
  const factors = (data?.totp ?? []).map((f) => ({
    id: f.id,
    name: f.friendly_name ?? "Authenticator",
    created: new Date(f.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
  }));
  const remaining = factors.length ? await remainingRecoveryCodes(s.userId).catch(() => 0) : 0;
  const sp = await searchParams;
  // Worked out on the server, not from the URL: owners/admins with no factor must set one up (LOG-31).
  const required = factors.length === 0 && (await mustKeepMfa(s.userId));
  return (
    <main id="main" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Security</h1>
      <SecurityPanel factors={factors} remaining={remaining} reenrol={sp.reenrol === "1"}
        required={required} returnTo={sp.next ? safeNext(sp.next) : undefined} />
    </main>
  );
}
