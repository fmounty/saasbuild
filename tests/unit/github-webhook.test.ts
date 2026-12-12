import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseMergedPullRequest, verifyGithubSignature } from "@/lib/github/webhook";

const SECRET = "whsec_test_secret";
const sign = (body: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
const merged = {
  action: "closed",
  pull_request: { number: 7, title: "Add dark mode", body: "Adds a toggle", merged: true, merged_at: "2026-12-12T04:00:00Z",
    html_url: "https://github.com/acme/app/pull/7", user: { login: "dev" }, labels: [{ name: "feature" }], secret_extra: "ignored" },
  repository: { id: 99, full_name: "acme/app" },
  installation: { id: 4242 },
};

describe("GitHub webhook signature (SEC-20)", () => {
  const body = JSON.stringify(merged);
  it("accepts the correct signature", () => expect(verifyGithubSignature(body, sign(body), SECRET)).toBe(true));
  it("rejects a wrong secret, a tampered body, a missing or malformed header", () => {
    expect(verifyGithubSignature(body, sign(body, "other"), SECRET)).toBe(false);
    expect(verifyGithubSignature(body + " ", sign(body), SECRET)).toBe(false);
    expect(verifyGithubSignature(body, null, SECRET)).toBe(false);
    expect(verifyGithubSignature(body, "sha1=abc", SECRET)).toBe(false);
    expect(verifyGithubSignature(body, "sha256=short", SECRET)).toBe(false);
  });
  it("never verifies with an empty secret", () => expect(verifyGithubSignature(body, sign(body, ""), "")).toBe(false));
});

describe("merged pull request parsing (DAT-01)", () => {
  it("extracts only the fields we use", () => {
    const pr = parseMergedPullRequest(merged)!;
    expect(pr).toEqual({ installationId: 4242, githubRepoId: 99, repoFullName: "acme/app", number: 7, title: "Add dark mode",
      body: "Adds a toggle", labels: ["feature"], authorLogin: "dev", htmlUrl: "https://github.com/acme/app/pull/7", mergedAt: "2026-12-12T04:00:00Z" });
    expect(JSON.stringify(pr)).not.toContain("secret_extra");
  });
  it("ignores closed-but-not-merged and other actions", () => {
    expect(parseMergedPullRequest({ ...merged, pull_request: { ...merged.pull_request, merged: false } })).toBeNull();
    expect(parseMergedPullRequest({ ...merged, action: "opened" })).toBeNull();
  });
  it("rejects non-GitHub URLs", () => {
    expect(parseMergedPullRequest({ ...merged, pull_request: { ...merged.pull_request, html_url: "https://evil.example/x" } })).toBeNull();
  });
});
