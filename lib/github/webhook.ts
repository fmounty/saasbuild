import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** SEC-20: verify GitHub's X-Hub-Signature-256 over the RAW body, in constant time, before parsing anything. */
export function verifyGithubSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith("sha256=") || !secret) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Only the fields we use (DAT-01). Anything else in GitHub's payload is ignored. */
const MergedPr = z.object({
  action: z.literal("closed"),
  pull_request: z.object({
    number: z.number().int().positive(),
    title: z.string().max(500),
    body: z.string().max(65536).nullable(),
    merged: z.literal(true),
    merged_at: z.iso.datetime({ offset: true }),
    html_url: z.string().regex(/^https:\/\/github\.com\//),
    user: z.object({ login: z.string().max(100) }).nullable(),
    labels: z.array(z.object({ name: z.string().max(100) })).max(100),
  }),
  repository: z.object({ id: z.number().int().positive(), full_name: z.string().max(200) }),
  installation: z.object({ id: z.number().int().positive() }),
});

export type MergedPullRequest = {
  installationId: number;
  githubRepoId: number;
  repoFullName: string;
  number: number;
  title: string;
  body: string | null;
  labels: string[];
  authorLogin: string | null;
  htmlUrl: string;
  mergedAt: string;
};

/** Returns the merged PR, or null for any other pull_request event (opened, closed-unmerged, …). */
export function parseMergedPullRequest(payload: unknown): MergedPullRequest | null {
  const p = MergedPr.safeParse(payload);
  if (!p.success) return null;
  const pr = p.data.pull_request;
  return {
    installationId: p.data.installation.id,
    githubRepoId: p.data.repository.id,
    repoFullName: p.data.repository.full_name,
    number: pr.number,
    title: pr.title,
    body: pr.body,
    labels: pr.labels.map((l) => l.name),
    authorLogin: pr.user?.login ?? null,
    htmlUrl: pr.html_url,
    mergedAt: pr.merged_at,
  };
}
