import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { requirePageMembership, requirePageUser } from "@/lib/auth/page-guards";
import { roleAtLeast } from "@/lib/auth/roles";
import { SLUG_RE } from "@/lib/workspaces/slug";
import { DraftCard } from "./DraftCard";

export const metadata: Metadata = { title: "Drafts" };

type Row = {
  id: string;
  audience: "engineer" | "customer";
  body_md: string;
  status: "draft" | "approved" | "discarded";
  approved_at: string | null;
  pull_requests: { number: number; title: string; html_url: string | null; merged_at: string } | null;
};

const AUDIENCE = { customer: "For customers", engineer: "For engineers" } as const;
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });

/** Drafts review (SEC-51). Everything comes through RLS; non-members get a 404. Editors act, viewers read. */
export default async function DraftsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) notFound();
  const path = `/app/w/${slug}/drafts`;
  const s = await requirePageUser(path);
  const { data: ws } = await s.supabase.from("workspaces").select("id, name").eq("slug", slug).maybeSingle();
  if (!ws) notFound();
  const m = await requirePageMembership(path, ws.id);
  const canEdit = roleAtLeast(m.role, "editor");

  // Separate queries per status, so a pile of old approved/discarded drafts can never push pending ones off the page.
  const cols = "id, audience, body_md, status, approved_at, pull_requests(number, title, html_url, merged_at)";
  const [pendingQ, approvedQ, discardedQ] = await Promise.all([
    s.supabase.from("drafts").select(cols).eq("workspace_id", ws.id).eq("status", "draft")
      .order("created_at", { ascending: true }).limit(200).returns<Row[]>(),
    s.supabase.from("drafts").select(cols).eq("workspace_id", ws.id).eq("status", "approved")
      .order("approved_at", { ascending: false }).limit(50).returns<Row[]>(),
    s.supabase.from("drafts").select("id", { count: "exact", head: true }).eq("workspace_id", ws.id).eq("status", "discarded"),
  ]);
  // SEC-48: never show an empty list for a failed query
  if (pendingQ.error || approvedQ.error || discardedQ.error) throw new Error("Couldn't load drafts");
  const pending = pendingQ.data ?? [];
  const approved = approvedQ.data ?? [];
  const discardedCount = discardedQ.count ?? 0;

  const prLabel = (r: Row) => (r.pull_requests ? `#${r.pull_requests.number} ${r.pull_requests.title}` : "Pull request");

  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <a href="/app" className="underline">Workspaces</a> <span aria-hidden="true">/</span>{" "}
        <a href={`/app/w/${slug}`} className="underline">{ws.name}</a> <span aria-hidden="true">/</span>{" "}
        <span aria-current="page">Drafts</span>
      </nav>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Drafts</h1>
        <p className="text-muted">
          {canEdit
            ? "Nothing is published until someone approves it. Edit anything that isn't right first."
            : "You can read drafts. Editors and owners approve them."}
        </p>
      </div>

      <section aria-labelledby="pending-h" className="flex flex-col gap-4">
        <h2 id="pending-h" tabIndex={-1} className="text-xl font-semibold">Waiting for review ({pending.length})</h2>
        <p id="drafts-status" role="status" className="sr-only" />
        {pending.length === 0 ? (
          <p className="rounded-[var(--r-lg)] bg-surface p-6 text-muted">
            No drafts are waiting. Once GitHub is connected, a draft will appear here for each merged pull request.
            Connecting GitHub isn&apos;t available yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-4" aria-label="Drafts waiting for review">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 rounded-[var(--r-lg)] border border-line p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold">
                    {r.pull_requests?.html_url ? (
                      <a href={r.pull_requests.html_url} className="underline" rel="noopener noreferrer nofollow" target="_blank">
                        {prLabel(r)}<span className="sr-only"> (opens GitHub in a new tab)</span>
                      </a>
                    ) : prLabel(r)}
                  </h3>
                  <span className="rounded-[var(--r-sm)] bg-surface px-2 py-1 text-sm">{AUDIENCE[r.audience]}</span>
                </div>
                {canEdit ? (
                  <DraftCard draftId={r.id} body={r.body_md} heading={`${prLabel(r)}, ${AUDIENCE[r.audience].toLowerCase()}`}
                    preview={<SafeMarkdown>{r.body_md}</SafeMarkdown>} />
                ) : (
                  <SafeMarkdown>{r.body_md}</SafeMarkdown>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="approved-h" className="flex flex-col gap-4">
        <h2 id="approved-h" className="text-xl font-semibold">Approved{approved.length === 50 ? " (latest 50)" : ` (${approved.length})`}</h2>
        {approved.length === 0 ? (
          <p className="text-muted">Nothing approved yet.</p>
        ) : (
          <ul className="flex flex-col gap-4" aria-label="Approved drafts">
            {approved.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 rounded-[var(--r-lg)] bg-surface p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold">{prLabel(r)}</h3>
                  <span className="text-sm text-muted">
                    {AUDIENCE[r.audience]}{r.approved_at ? ` · approved ${date(r.approved_at)}` : ""}
                  </span>
                </div>
                <SafeMarkdown>{r.body_md}</SafeMarkdown>
              </li>
            ))}
          </ul>
        )}
        {discardedCount > 0 && <p className="text-sm text-muted">{discardedCount} discarded draft{discardedCount === 1 ? "" : "s"} hidden.</p>}
      </section>
    </main>
  );
}
