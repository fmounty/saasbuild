import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth/page-guards";
import { SLUG_RE } from "@/lib/workspaces/slug";

export const metadata: Metadata = { title: "Workspace" };

/** Workspace home. RLS means a non-member simply gets no row → 404, not "forbidden" (no existence leak). */
export default async function WorkspacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) notFound();
  const s = await requirePageUser(`/app/w/${slug}`);
  const { data: ws } = await s.supabase.from("workspaces").select("id, name, slug, plan").eq("slug", slug).maybeSingle();
  if (!ws) notFound();
  const { data: me } = await s.supabase.from("memberships").select("role").eq("workspace_id", ws.id).eq("user_id", s.userId).maybeSingle();

  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-12">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <a href="/app" className="underline">Workspaces</a> <span aria-hidden="true">/</span> <span aria-current="page">{ws.name}</span>
      </nav>
      <h1 className="text-3xl font-semibold tracking-tight">{ws.name}</h1>
      <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-muted">Your role</dt><dd>{me?.role ?? "member"}</dd>
        <dt className="text-muted">Plan</dt><dd className="capitalize">{ws.plan}</dd>
        <dt className="text-muted">Changelog address</dt><dd className="font-mono">/{ws.slug}/changelog</dd>
      </dl>
      <section aria-labelledby="next-h" className="max-w-xl rounded-[var(--r-lg)] bg-surface p-6">
        <h2 id="next-h" className="text-xl font-semibold">Next: connect GitHub</h2>
        <p className="mt-2 text-muted">
          Connecting a repository lets Mergeletter draft release notes from merged pull requests. This arrives in the next release.
        </p>
      </section>
    </main>
  );
}
