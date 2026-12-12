import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESERVED_SLUGS, slugify, slugProblem, SLUG_RE } from "@/lib/workspaces/slug";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const allSql = readdirSync(MIGRATIONS).sort().map((f) => readFileSync(join(MIGRATIONS, f), "utf8")).join("\n");
const appRoutes = readdirSync(join(process.cwd(), "app"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => (d.name.startsWith("(") ? readdirSync(join(process.cwd(), "app", d.name)) : [d.name]))
  .filter((n) => /^[a-z][a-z0-9-]*$/.test(n));

describe("workspace slugs", () => {
  it.each([
    ["Acme Ltd", "acme-ltd"],
    ["  Café Déjà Vu!! ", "cafe-deja-vu"],
    ["--Weird__Name--", "weird-name"],
    ["x".repeat(60), "x".repeat(40)],
  ])("slugify(%j) = %s", (input, want) => expect(slugify(input)).toBe(want));

  it("regex matches the database CHECK constraint (read from the migration)", () => {
    const db = /slug\s+text not null unique check \(slug ~ '([^']+)'\)/.exec(allSql)?.[1];
    expect(db).toBeDefined();
    expect(SLUG_RE.source).toBe(db);
  });

  it("reserved list matches the database CHECK (read from the migration)", () => {
    const block = /workspaces_slug_not_reserved check \(([\s\S]*?)\]::text\[\]/.exec(allSql)?.[1] ?? "";
    const db = [...block.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]).sort();
    expect(db).toEqual([...RESERVED_SLUGS].sort());
  });

  it("every top-level route is reserved, so a workspace can never shadow a page", () => {
    for (const r of appRoutes) expect(RESERVED_SLUGS as readonly string[]).toContain(r);
  });

  it.each([
    ["ab", true], ["abc", false], ["-abc", true], ["abc-", true], ["ABC", true], ["a".repeat(41), true], ["admin", true], ["privacy", true], ["terms", true], ["privacy-co", false], ["acme-ltd", false],
  ])("slugProblem(%s) → problem: %s", (slug, hasProblem) => expect(Boolean(slugProblem(slug))).toBe(hasProblem));
});
