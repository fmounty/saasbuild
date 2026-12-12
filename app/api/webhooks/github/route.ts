// public: GitHub webhook. Authenticated by HMAC signature (SEC-20), not by a user session.
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { limit } from "@/lib/security/ratelimit";
import { parseMergedPullRequest, verifyGithubSignature } from "@/lib/github/webhook";
import { readLimited } from "@/lib/http/read-limited";
import { clientIp } from "@/lib/security/request-context";

const MAX_BODY = 1024 * 1024; // pull_request payloads are far smaller
const reply = (status: number, message: string) =>
  NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Order matters (SEC-20):
 *  0. generous per-IP limit (caps unsigned junk without a shared bucket real deliveries could lose)
 *  1. streamed size cap → 2. signature (constant time, raw body) → 3. rate limit (only signed requests count, so
 *  unsigned junk can't starve real GitHub deliveries) → 4. already processed? → 5. do the work, checking
 *  every write → 6. record the delivery ONLY after success, so a failure can be redelivered from GitHub.
 * Step 5 is idempotent (upsert on repository_id+number), so a race between two copies is harmless.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return reply(503, "Webhook not configured.");

  if (!(await limit("webhook:ip", await clientIp())).success) return reply(429, "Slow down.");

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY) return reply(413, "Too large.");
  const raw = await readLimited(req, MAX_BODY); // streamed: no buffering past the cap even without content-length
  if (raw === null) return reply(413, "Too large.");

  if (!verifyGithubSignature(raw, req.headers.get("x-hub-signature-256"), secret)) return reply(401, "Bad signature.");
  if (!(await limit("webhook:github", "signed")).success) return reply(429, "Slow down.");

  const event = req.headers.get("x-github-event") ?? "";
  const delivery = req.headers.get("x-github-delivery") ?? "";
  if (!/^[A-Za-z0-9-]{8,100}$/.test(delivery)) return reply(400, "Missing delivery id.");

  const db = createAdminClient();
  const seen = await db.from("webhook_deliveries").select("delivery_id").eq("delivery_id", delivery).maybeSingle();
  if (seen.error) return reply(500, "Try again.");
  if (seen.data) return reply(200, "Already processed.");

  let recorded = 0;
  if (event === "pull_request") {
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return reply(400, "Invalid JSON.");
    }
    const pr = parseMergedPullRequest(payload);
    if (pr) {
      const repos = await db
        .from("repositories")
        .select("id, workspace_id")
        .eq("github_repo_id", pr.githubRepoId)
        .eq("installation_id", pr.installationId)
        .eq("enabled", true);
      if (repos.error) return reply(500, "Try again.");
      for (const r of repos.data ?? []) {
        const up = await db.from("pull_requests").upsert(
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
        if (up.error) {
          console.error("[webhook:github] upsert failed", up.error.code); // no payload, no PII (DAT-06)
          return reply(500, "Try again.");
        }
        recorded++;
      }
    }
  }

  const mark = await db.from("webhook_deliveries").insert({ delivery_id: delivery, source: "github", event: event.slice(0, 100) });
  if (mark.error && mark.error.code !== "23505") return reply(500, "Try again.");
  // Drafting runs asynchronously in the worker (next PR); the webhook stays fast (ARCHITECTURE §6).
  return reply(202, event === "pull_request" ? `Recorded for ${recorded} workspace(s).` : "Ignored event.");
}
