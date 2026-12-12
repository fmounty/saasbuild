#!/usr/bin/env node
// LOG-02 / SEC-02: fail the build if browser bundles contain a Supabase client or server secrets.
// Run after `next build`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = ".next/static";
const FORBIDDEN = [
  { re: /GoTrueClient|@supabase\/auth-js|createBrowserClient/, why: "Supabase auth client in browser bundle (LOG-02)" },
  { re: /sb-[a-z0-9]+-auth-token/, why: "Supabase auth cookie name in browser bundle (LOG-01)" },
  { re: /SUPABASE_SECRET_KEY|service_role/, why: "service-role reference in browser bundle (SEC-02)" },
  { re: /sb_secret_[A-Za-z0-9]/, why: "Supabase secret key in browser bundle (SEC-02)" },
  { re: /localStorage\.setItem\([^)]*(token|session|auth)/i, why: "token written to localStorage (LOG-01)" },
];

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (p.endsWith(".js")) yield p;
  }
}

let failures = 0;
let scanned = 0;
for (const f of files(ROOT)) {
  scanned++;
  const src = readFileSync(f, "utf8");
  for (const { re, why } of FORBIDDEN) {
    if (re.test(src)) {
      console.error(`✗ ${f}: ${why}`);
      failures++;
    }
  }
}
console.log(`Scanned ${scanned} client chunks: ${failures ? `${failures} violation(s)` : "clean"}`);
process.exit(failures ? 1 : 0);
