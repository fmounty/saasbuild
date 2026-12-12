// public: GitHub webhook. Authenticated by HMAC signature (SEC-20), not by a user session.
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { limit } from "@/lib/security/ratelimit";
import { parseMergedPullRequest, verifyGithubSignature } from "@/lib/github/webhook";

const MAX_BODY = 1024 * 1024; // pull_request payloads are far smaller
const reply = (status: number, message: string) =>
  NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return reply(503, "Webhook not configured.");
  if (!(await limit("webhook:github", "all")).success) return reply(429, "Slow down.");

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY) return reply(413, "Too large.");
  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(413, "Too large.");

  // 1. Signature first. Nothing is parsed until it checks out.
  if (!verifyGithubSignature(raw, req.headers.get("x-hub-signature-256"), secret)) return reply(401, "Bad signature.");

  const event = req.headers.get("x-github-event") ?? "";
  const delivery = req.headers.get("x-github-delivery") ?? "";
  if (!/^[A-Za-z0-9-]{8,100}$/.test(delivery)) return reply(400, "Missing delivery id.");

  // 2. Idempotency: GitHub retries; each delivery is processed once.
  const db = createAdminClient();
  const { error: dupErr } = await db.from("webhook_deliveries").insert({ delivery_id: delivery, source: "github", event });
  if (dupErr?.code === "23505") return reply(200, "Already processed.");
  if (dupErr) return reply(500, "Try again.");

  if (event !== "pull_request") return reply(202, "Ignored event.");
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return reply(400, "Invalid JSON.");
  }
  const pr = parseMergedPullRequest(payload);
  if (!pr) return reply(202, "Not a merged pull request.");

  // 3. Record the PR for every workspace that enabled this repo through this installation.
  const { data: repos } = await db
    .from("repositories")
    .select("id, workspace_id")
    .eq("github_repo_id", pr.githubRepoId)
    .eq("installation_id", pr.installationId)
    .eq("enabled", true);
  for (const r of repos ?? []) {
    await db.from("pull_requests").upsert(
      {
        workspace_id: r.workspace_id,
        repository_id: r.id,
        number: pr.number,
        title: pr.title,
        body: pr.body,
        labels: pr.labels,
        author_login: pr.authorLogin,
        html_url: pr.htmlUrl,
        merged_at: pr.mergedAt,
      },
      { onConflict: "repository_id,number" },
    );
  }
  // Drafting runs asynchronously in the worker (next PR); the webhook stays fast (ARCHITECTURE §6).
  return reply(202, `Recorded for ${repos?.length ?? 0} workspace(s).`);
}
