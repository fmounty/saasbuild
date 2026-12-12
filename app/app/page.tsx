import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/page-guards";

export const metadata: Metadata = { title: "Dashboard" };

export default async function AppHome({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requirePageUser("/app");
  const sp = await searchParams;
  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Welcome</h1>
      {sp.password === "updated" && <p role="status" className="rounded-[var(--r-sm)] bg-surface px-3 py-2">Your password has been changed and other devices were signed out.</p>}
      <p className="text-muted">Signed in as {s.email}. Workspaces and GitHub connection arrive in the next release.</p>
      {s.aal !== "aal2" && (
        <p><a href="/app/settings/security" className="text-accent underline">Turn on two-factor authentication</a> to protect your account.</p>
      )}
    </main>
  );
}
