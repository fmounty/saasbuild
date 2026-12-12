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

describe("Sentry span scrubber (DAT-06, streamed traces)", () => {
  const span = {
    trace_id: "t", span_id: "s", name: "GET /auth/confirm?token_hash=abc123&type=signup", start_timestamp: 1, status: "ok" as const,
    is_segment: true,
    attributes: {
      "http.request.header.cookie": "sb-access-token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop",
      "http.request.header.authorization": "Bearer abc.def.ghi",
      "url.query": "email=a@b.co",
      "url.full": "https://x.supabase.co/auth/v1/otp?email=jo@example.com",
      "client.address": "81.2.69.160",
      "user.email": "jo@example.com",
      "http.route": "/auth/confirm",
      "http.response.status_code": 200,
      "db.statement": "select * from profiles where email = 'jo@example.com'",
    },
    links: [{ context: {}, attributes: { "user.ip_address": "10.0.0.1", note: "from 81.2.69.160" } }],
  };
  const out = scrubSpan(span);

  it("drops sensitive attributes entirely", () => {
    for (const k of ["http.request.header.cookie", "http.request.header.authorization", "url.query", "client.address", "user.email"])
      expect(out.attributes).not.toHaveProperty(k);
  });
  it("scrubs values of the remaining attributes and the span name", () => {
    expect(out.name).toBe("GET /auth/confirm?token_hash=[filtered]&type=signup");
    expect(out.attributes["url.full"]).toBe("https://x.supabase.co/auth/v1/otp?email=[email]");
    expect(out.attributes["db.statement"]).toContain("[email]");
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
  it("is wired into the shared Sentry options, in streaming mode, with no ignored transaction hook", () => {
    expect(commonOptions.traceLifecycle).toBe("stream");
    expect(commonOptions.beforeSendSpan).toBe(scrubSpan);
    expect(commonOptions).not.toHaveProperty("beforeSendTransaction");
  });
});
