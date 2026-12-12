import { describe, expect, it } from "vitest";
import { scrubEvent, scrubString } from "@/lib/observability/scrub";

describe("Sentry scrubber (DAT-06)", () => {
  it.each([
    ["login failed for frankie@acme.io", "login failed for [email]"],
    ["Authorization: Bearer abcdefgh12345678", "Authorization: Bearer [token]"],
    ["/auth/confirm?token_hash=abc123&type=recovery", "/auth/confirm?token_hash=[filtered]&type=recovery"],
    ["from 81.2.69.160", "from [ip]"],
    ["key sb_secret_N7UND0UgjKTVK-Uodkm0Hg", "key [supabase-key]"],
  ])("%s", (input, want) => expect(scrubString(input)).toBe(want));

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
