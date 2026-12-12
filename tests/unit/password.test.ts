import { describe, expect, it } from "vitest";
import { checkPassword, passwordLength } from "@/lib/security/password-policy";
import { checkBreached, findSuffix, sha1Hex } from "@/lib/security/hibp";

const rule = (pw: string, id: string, email?: string) =>
  checkPassword(pw, { email }).rules.find((r) => r.id === id)?.met;

describe("password policy (LOG-10…12)", () => {
  it("requires at least 12 characters", () => {
    expect(rule("short", "length")).toBe(false);
    expect(rule("twelve chars", "length")).toBe(true);
  });
  it("counts emoji and accents as single characters", () => {
    expect(passwordLength("ééé🙂🙂")).toBe(5);
  });
  it("caps length at 128", () => {
    expect(rule("a".repeat(129), "maxLength")).toBe(false);
  });
  it("rejects passwords containing the email name", () => {
    expect(rule("frankie-loves-release-notes", "noEmail", "frankie@acme.io")).toBe(false);
  });
  it("rejects the product name", () => {
    expect(rule("my mergeletter password", "noProductName")).toBe(false);
  });
  it("rejects repeated and weak patterns", () => {
    expect(checkPassword("aaaaaaaaaaaaaaa").ok).toBe(false);
    expect(checkPassword("password123456").ok).toBe(false);
    expect(checkPassword("qwertyuiop1234").ok).toBe(false);
  });
  it("accepts a long passphrase with no composition rules", () => {
    expect(checkPassword("violet tram oyster lantern").ok).toBe(true);
  });
});

describe("HIBP k-anonymity check (LOG-13)", () => {
  it("hashes with SHA-1 uppercase hex", async () => {
    expect(await sha1Hex("password")).toBe("5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8");
  });

  it("sends only the 5-char prefix, with padding", async () => {
    let calledUrl = "";
    let padding: string | null = null;
    const fake = (async (url: string, init?: RequestInit) => {
      calledUrl = url;
      padding = new Headers(init?.headers).get("Add-Padding");
      return new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:3861493\r\nAAAA:0\r\n");
    }) as unknown as typeof fetch;
    const r = await checkBreached("password", fake);
    expect(calledUrl).toBe("https://api.pwnedpasswords.com/range/5BAA6");
    expect(calledUrl).not.toContain("1E4C9B93");
    expect(padding).toBe("true");
    expect(r).toEqual({ breached: true, count: 3861493 });
  });

  it("treats padded zero-count entries as not breached", () => {
    expect(findSuffix("ABC:0\nDEF:2", "ABC")).toBe(0);
  });

  it("reports unavailability instead of guessing", async () => {
    const down = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    expect(await checkBreached("x", down)).toEqual({ breached: null, error: "hibp_status_503" });
  });
});
