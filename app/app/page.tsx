import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/page-guards";
import { CreateWorkspaceForm } from "./workspaces/CreateWorkspaceForm";

export const metadata: Metadata = { title: "Dashboard" };

type Row = { role: string; workspaces: { name: string; slug: string } | null };

export default async function AppHome({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requirePageUser("/app");
  const sp = await searchParams;
  // RLS returns only this user's memberships (SEC-33/34).
  const { data, error } = await s.supabase
    .from("memberships")
    .select("role, workspaces(name, slug)")
    .eq("user_id", s.userId)
    .order("created_at", { ascending: true })
    .returns<Row[]>();
  // SEC-48: a failed query must not masquerade as "you have no workspaces".
  if (error) throw new Error("Couldn't load workspaces");
  const workspaces = (data ?? []).filter((r) => r.workspaces);

  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your workspaces</h1>
        <p className="text-muted">Signed in as {s.email}.</p>
      </div>
      {sp.password === "updated" && (
        <p role="status" className="rounded-[var(--r-sm)] bg-surface px-3 py-2">Your password has been changed and other devices were signed out.</p>
      )}

      {workspaces.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label="Workspaces">
          {workspaces.map((w) => (
            <li key={w.workspaces!.slug}>
              <a href={`/app/w/${w.workspaces!.slug}`}
                className="flex min-h-11 flex-col gap-1 rounded-[var(--r-lg)] border border-line p-5 shadow-[var(--e2)] hover:bg-surface">
                <span className="text-lg font-semibold">{w.workspaces!.name}</span>
                <span className="text-sm text-muted">/{w.workspaces!.slug} · {w.role}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">You don&apos;t have a workspace yet. Create one to connect GitHub and start drafting release notes.</p>
      )}

      <section aria-labelledby="create-h" className="flex max-w-md flex-col gap-4 rounded-[var(--r-lg)] bg-surface p-6">
        <h2 id="create-h" className="text-xl font-semibold">Create a workspace</h2>
        <p className="text-sm text-muted">You&apos;ll be its owner. Owners must use two-factor authentication, so we&apos;ll help you set it up if needed.</p>
        <CreateWorkspaceForm />
      </section>
    </main>
  );
}
