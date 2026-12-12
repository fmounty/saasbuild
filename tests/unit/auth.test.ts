import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/auth/redirect";
import { atLeast } from "@/lib/auth/timing";
import { generateCode, generateCodes, hashCode, normalizeCode, verifyCode } from "@/lib/auth/recovery-codes";

describe("safeNext (open-redirect protection)", () => {
  it.each([
    ["/app", "/app"],
    ["/app/settings/security?tab=2#x", "/app/settings/security?tab=2#x"],
    ["https://evil.com", "/app"],
    ["//evil.com", "/app"],
    ["/\\evil.com", "/app"],
    ["\\\\evil.com", "/app"],
    ["javascript:alert(1)", "/app"],
    ["/app\u0000x", "/app"],
    ["", "/app"],
    [undefined, "/app"],
    [42, "/app"],
  ])("%j → %s", (input, want) => {
    expect(safeNext(input)).toBe(want);
  });
});

describe("timing floor (LOG-21/40)", () => {
  it("pads fast responses up to the floor", async () => {
    const t = Date.now();
    await atLeast(120, Promise.resolve("ok"));
    expect(Date.now() - t).toBeGreaterThanOrEqual(115);
  });
  it("still pads when the work fails", async () => {
    const t = Date.now();
    await expect(atLeast(120, Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(Date.now() - t).toBeGreaterThanOrEqual(115);
  });
});

describe("recovery codes (LOG-32)", () => {
  it("are formatted XXXX-XXXX-XXXX with no look-alike characters", () => {
    for (let i = 0; i < 200; i++) expect(generateCode()).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  });
  it("come as 10 unique codes", () => {
    expect(new Set(generateCodes()).size).toBe(10);
  });
  it("accept what people type: lower case, spaces, missing dashes", () => {
    expect(normalizeCode(" abcd efgh jkmn ")).toBe("ABCD-EFGH-JKMN");
    expect(normalizeCode("abcdefghjkmn")).toBe("ABCD-EFGH-JKMN");
  });
  it("reject wrong length and ambiguous characters", () => {
    expect(normalizeCode("ABCD-EFGH")).toBeNull();
    expect(normalizeCode("ABCD-EFGH-JKM0")).toBeNull(); // 0 is not in the alphabet
  });
  it("are stored as argon2id hashes that verify only the right code", async () => {
    const code = generateCode();
    const stored = await hashCode(code);
    expect(stored.startsWith("$argon2id$")).toBe(true);
    expect(stored).not.toContain(code);
    expect(await verifyCode(stored, code)).toBe(true);
    expect(await verifyCode(stored, generateCode())).toBe(false);
    expect(await verifyCode("not-a-hash", code)).toBe(false);
  });
});
