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
