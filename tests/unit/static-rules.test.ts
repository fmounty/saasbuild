import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Cheap static guards for rules that are easy to break by accident. */
function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* sourceFiles(p);
    else if (/\.(ts|tsx)$/.test(p)) yield p;
  }
}
const files = ["app", "lib", "components"].flatMap((d) => [...sourceFiles(d)]);
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("static security rules", () => {
  it("MFA level is never read from the cookie's cached user (call must pass the access token)", () => {
    const offenders = files.filter((f) => /getAuthenticatorAssuranceLevel\(\s*\)/.test(strip(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });
  it("no dangerouslySetInnerHTML anywhere (SEC-42)", () => {
    expect(files.filter((f) => strip(readFileSync(f, "utf8")).includes("dangerouslySetInnerHTML"))).toEqual([]);
  });
  it("no localStorage/sessionStorage token handling in app code (LOG-01)", () => {
    expect(files.filter((f) => /(localStorage|sessionStorage)\.setItem/.test(strip(readFileSync(f, "utf8"))))).toEqual([]);
  });
  it("no role checks against user_metadata (SEC-32)", () => {
    expect(files.filter((f) => /user_metadata/.test(strip(readFileSync(f, "utf8"))))).toEqual([]);
  });
  it("every /admin page and layout checks admin on the server (SEC-31)", () => {
    const adminFiles = files.filter((f) => /^app\/admin\/.*(page|layout)\.tsx$/.test(f.replaceAll("\\", "/")));
    expect(adminFiles.length).toBeGreaterThan(0);
    expect(adminFiles.filter((f) => !readFileSync(f, "utf8").includes("requirePageAdmin("))).toEqual([]);
  });
  it("Turnstile tokens are never forwarded to Supabase (single verifier, SEC-21)", () => {
    expect(files.filter((f) => /captchaToken\s*:/.test(strip(readFileSync(f, "utf8"))))).toEqual([]);
  });
  it("every route handler either guards or is marked public (SEC-30)", () => {
    const routes = files.filter((f) => /(^|\/)route\.ts$/.test(f.replaceAll("\\", "/")));
    const unguarded = routes.filter((f) => {
      const src = readFileSync(f, "utf8");
      return !/require(User|Membership|Admin)\(/.test(src) && !/\/\/ public:/.test(src);
    });
    expect(unguarded).toEqual([]);
  });
  it("the secret-key auth client never exposes auth.admin (SEC-02)", () => {
    const src = strip(readFileSync("lib/supabase/server.ts", "utf8"));
    expect(src).not.toMatch(/return\s+client\.auth\s*;/);
    expect(src).not.toMatch(/admin\s*:/);
  });
  it("every exported Server Action file either guards or is marked public (SEC-30)", () => {
    const actionFiles = files.filter((f) => /^\s*["']use server["']/.test(readFileSync(f, "utf8")));
    const unguarded = actionFiles.filter((f) => {
      const src = readFileSync(f, "utf8");
      return !/require(User|Membership|Admin)\(/.test(src) && !/\/\/ public:/.test(src);
    });
    expect(unguarded).toEqual([]);
  });
});
