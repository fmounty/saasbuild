import { describe, expect, it } from "vitest";
import { scrubEvent, scrubString } from "@/lib/observability/scrub";

describe("Sentry scrubber (DAT-06)", () => {
  it.each([
    ["login failed for frankie@acme.io", "login failed for [email]"],
    ["Authorization: Bearer abcdefgh12345678", "Authorization: Bearer [token]"],
    ["/auth/confirm?token_hash=abc123&type=recovery", "/auth/confirm?token_hash=[filtered]&type=recovery"],
    ["from 81.2.69.160", "from [ip]"],
    ["v6 2001:db8::1 and fe80::1 and ::1 here", "v6 [ip] and [ip] and [ip] here"],
    ["time 12:30 stays", "time 12:30 stays"],
    ["key sb_secret_N7UND0UgjKTVK-Uodkm0Hg", "key [supabase-key]"],
  ])("%s", (input, want) => expect(scrubString(input)).toBe(want));

  it("fails closed on very deep structures and scrubs bare query strings", () => {
    let deep: Record<string, unknown> = { secret: "x@y.io" };
    for (let i = 0; i < 20; i++) deep = { n: deep };
    expect(JSON.stringify(scrubEvent({ extra: deep }))).not.toContain("x@y.io");
    expect(scrubString("token=abc&type=x")).toBe("token=[filtered]&type=x");
    const e = scrubEvent({ request: { query_string: "token=abc" } });
    expect(e.request).toEqual({ query_string: "[filtered]" });
  });

  it("drops non-JWT tokens and our own sensitive headers by key", () => {
    const e = scrubEvent({ extra: { refresh_token: "v1.abcdef", apikey: "k", "x-loadtest-sig": "s", "cf-turnstile-response": "t" } });
    expect(Object.values(e.extra)).toEqual(["[filtered]", "[filtered]", "[filtered]", "[filtered]"]);
  });

  it("drops user identity, cookies, request bodies and sensitive keys anywhere", () => {
    const e = scrubEvent({
      user: { id: "u1", email: "a@b.co", ip_address: "1.2.3.4" },
      request: { cookies: { sb: "x" }, data: { password: "hunter2" }, url: "https://x.io/reset?token=abc" },
      extra: { nested: { password: "p", note: "mail me at x@y.io" } },
    });
    expect(e).not.toHaveProperty("user");
    expect(e.request).not.toHaveProperty("cookies");
    expect(e.request).not.toHaveProperty("data");
    expect(e.request.url).toBe("https://x.io/reset?token=[filtered]");
    expect(e.extra.nested.password).toBe("[filtered]");
    expect(e.extra.nested.note).toBe("mail me at [email]");
  });
});

import { scrubSpan } from "@/lib/observability/scrub";
import { commonOptions } from "@/lib/observability/sentry-options";

// Built at runtime so the source never contains a token-shaped string (gitleaks).
const FAKE_JWT = ["eyJ" + "x".repeat(12), "eyJ" + "y".repeat(12), "z".repeat(16)].join(".");

describe("Sentry span scrubber (DAT-06, streamed traces)", () => {
  const span = {
    trace_id: "t", span_id: "s", name: "GET /auth/confirm?token_hash=abc123&type=signup", start_timestamp: 1, status: "ok" as const,
    is_segment: true,
    attributes: {
      "http.request.header.cookie": `sb-access-token=${FAKE_JWT}`,
      "http.request.header.authorization": "Bearer abc.def.ghi",
      "url.query": "email=a@b.co",
      "url.full": "https://x.supabase.co/auth/v1/otp?redirect_to=https%3A%2F%2Fapp&unlisted=jo%40example.com#frag",
      "http.target": "/reset/update?anything=secret-ish",
      "client.address": "81.2.69.160",
      "user.email": "jo@example.com",
      "user.id": "u-123",
      "user.roles": "owner",
      "enduser.id": "e-1",
      "gen_ai.prompt": "Write release notes for …",
      "gen_ai.response.text": "Dark mode is here",
      "gen_ai.request.model": "claude-haiku-5-5",
      "note": "contact jo%40example.com",
      "sentry.segment.name": "GET /unsubscribe?name=Jo%20Bloggs&list=7",
      "custom.page": { value: "/s/acme?subscriber=Jo+Bloggs", unit: "" },
      "custom.list": ["/a?x=1", { value: "/b?y=2" }],
      "gen_ai.usage.input_tokens": 812,
      "gen_ai.system.message": "You write release notes",
      "gen_ai.response.tool_calls": "[…]",
      "gen_ai.embeddings.input": "secret text",
      "gen_ai.operation.name": "chat",
      "url.fragment": "access_token=abc",
      "http.route": "/auth/confirm",
      "http.response.status_code": 200,
      "db.statement": "select * from profiles where email = 'jo@example.com'",
    },
    links: [{ context: {}, attributes: { "user.ip_address": "10.0.0.1", note: "from 81.2.69.160" } }],
  };
  const out = scrubSpan(span);

  it("drops sensitive attributes entirely", () => {
    for (const k of ["http.request.header.cookie", "http.request.header.authorization", "url.query", "client.address", "user.email",
      "user.id", "user.roles", "enduser.id", "db.statement", "gen_ai.prompt", "gen_ai.response.text",
      "gen_ai.system.message", "gen_ai.response.tool_calls", "gen_ai.embeddings.input", "url.fragment"])
      expect(out.attributes).not.toHaveProperty(k);
  });
  it("scrubs values of the remaining attributes and the span name", () => {
    expect(out.name).toBe("GET /auth/confirm?[filtered]");
    expect(out.attributes["url.full"]).toBe("https://x.supabase.co/auth/v1/otp?[filtered]");
    expect(out.attributes["http.target"]).toBe("/reset/update?[filtered]");
    expect(out.attributes["note"]).toBe("contact [email]");
    expect(out.attributes["gen_ai.request.model"]).toBe("claude-haiku-5-5");
    expect(out.attributes["sentry.segment.name"]).toBe("GET /unsubscribe?[filtered]");
    expect(out.attributes["custom.page"]).toEqual({ value: "/s/acme?[filtered]", unit: "" }); // AttributeObject
    expect(out.attributes["custom.list"]).toEqual(["/a?[filtered]", { value: "/b?[filtered]" }]);
    expect(out.attributes["gen_ai.usage.input_tokens"]).toBe(812); // cost metric kept (SEC-52)
    expect(out.attributes["gen_ai.operation.name"]).toBe("chat"); // allow-listed metadata
    expect(out.attributes["http.route"]).toBe("/auth/confirm");
    expect(out.attributes["http.response.status_code"]).toBe(200);
  });
  it("keeps the span's shape (spans can't be dropped from this hook)", () => {
    expect(out).toMatchObject({ trace_id: "t", span_id: "s", status: "ok", is_segment: true, start_timestamp: 1 });
  });
  it("scrubs link attributes too", () => {
    const l = (out.links as { attributes: Record<string, unknown> }[])[0]!;
    expect(l.attributes).not.toHaveProperty("user.ip_address");
    expect(l.attributes.note).toBe("from [ip]");
  });
  it("fails closed: if scrubbing throws, the original name and attributes are never returned", () => {
    const evil = { trace_id: "t", span_id: "s", name: "GET /x?token=abc", start_timestamp: 1, status: "ok", is_segment: false,
      get attributes(): Record<string, unknown> { throw new Error("boom"); } };
    const res = scrubSpan(evil as never) as Record<string, unknown>;
    expect(res).toMatchObject({ trace_id: "t", span_id: "s", name: "[scrub failed]", attributes: {} });
    expect(JSON.stringify(res)).not.toContain("token=abc");
  });
  it("percent-encoded emails are scrubbed in events too", () => {
    expect(scrubString("https://a/b?x=jo%40example.com")).toContain("[email]");
  });
  it("is wired into the shared Sentry options, in streaming mode, with no ignored transaction hook", () => {
    expect(commonOptions.traceLifecycle).toBe("stream");
    expect(commonOptions.beforeSendSpan).toBe(scrubSpan);
    expect(commonOptions).not.toHaveProperty("beforeSendTransaction");
  });
});
