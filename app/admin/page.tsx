import type { Metadata } from "next";
import { requirePageAdmin } from "@/lib/auth/page-guards";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

/** SEC-31: server-side admin check (DB role + aal2). Non-admins get a 404, not a hint that this exists. */
export default async function AdminPage() {
  await requirePageAdmin("/admin");
  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
      <p className="text-muted">Platform administration tools will live here.</p>
    </main>
  );
}
