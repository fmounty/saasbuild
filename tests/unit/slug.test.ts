import { describe, expect, it } from "vitest";
import { slugify, slugProblem, SLUG_RE } from "@/lib/workspaces/slug";

describe("workspace slugs", () => {
  it.each([
    ["Acme Ltd", "acme-ltd"],
    ["  Café Déjà Vu!! ", "cafe-deja-vu"],
    ["--Weird__Name--", "weird-name"],
    ["x".repeat(60), "x".repeat(40)],
  ])("slugify(%j) = %s", (input, want) => expect(slugify(input)).toBe(want));

  it("matches the database CHECK constraint exactly", () => {
    // Same pattern as supabase/migrations/…_init_core.sql
    expect(SLUG_RE.source).toBe("^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$");
  });

  it.each([
    ["ab", true], ["abc", false], ["-abc", true], ["abc-", true], ["ABC", true], ["a".repeat(41), true], ["admin", true], ["acme-ltd", false],
  ])("slugProblem(%s) → problem: %s", (slug, hasProblem) => expect(Boolean(slugProblem(slug))).toBe(hasProblem));
});
