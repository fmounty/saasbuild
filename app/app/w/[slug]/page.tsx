import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageMembership, requirePageUser } from "@/lib/auth/page-guards";
import { SLUG_RE } from "@/lib/workspaces/slug";

export const metadata: Metadata = { title: "Workspace" };

/** Workspace home. RLS means a non-member simply gets no row → 404, not "forbidden" (no existence leak). */
export default async function WorkspacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) notFound();
  const s = await requirePageUser(`/app/w/${slug}`);
  const { data: ws } = await s.supabase.from("workspaces").select("id, name, slug, plan").eq("slug", slug).maybeSingle();
  if (!ws) notFound();
  const m = await requirePageMembership(`/app/w/${slug}`, ws.id);

  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-12">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <a href="/app" className="underline">Workspaces</a> <span aria-hidden="true">/</span> <span aria-current="page">{ws.name}</span>
      </nav>
      <h1 className="text-3xl font-semibold tracking-tight">{ws.name}</h1>
      <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-muted">Your role</dt><dd className="capitalize">{m.role}</dd>
        <dt className="text-muted">Plan</dt><dd className="capitalize">{ws.plan}</dd>
      </dl>
      <p><a href={`/app/w/${ws.slug}/drafts`} className="inline-flex min-h-11 items-center font-medium text-accent underline">Review drafts</a></p>
      <section aria-labelledby="next-h" className="max-w-xl rounded-[var(--r-lg)] bg-surface p-6">
        <h2 id="next-h" className="text-xl font-semibold">Next: connect GitHub</h2>
        <p className="mt-2 text-muted">
          Connecting a repository will let Mergeletter draft release notes from merged pull requests. It isn&apos;t available yet.
        </p>
      </section>
    </main>
  );
}
