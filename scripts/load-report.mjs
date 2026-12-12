#!/usr/bin/env node
// Turns k6 JSON summaries into the markdown table used in tests/load/reports/ (TESTING.md §5).
import { existsSync, readFileSync } from "node:fs";

const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);
const [burstFile, botFile, appLog] = process.argv.slice(2);
const a = read(burstFile);
const b = read(botFile);
const tick = (ok) => (ok ? "✅" : "❌");
const lines = ["## Load test results", ""];

if (a) {
  lines.push(
    "### Scenario A: 100 sign-ups in the same second",
    "| Metric | Result | Pass if | |",
    "|---|---|---|---|",
    `| Accepted sign-ups | ${a.legit_sent} / 100 | 100 | ${tick(a.legit_sent === 100)} |`,
    `| Told "busy, retry" | ${a.legit_busy} | 0 | ${tick(a.legit_busy === 0)} |`,
    `| Rejected for another reason | ${a.legit_rejected} | 0 | ${tick(a.legit_rejected === 0)} |`,
    `| Server errors (5xx / no response) | ${a.server_errors} | 0 | ${tick(a.server_errors === 0)} |`,
    `| End-to-end latency p50 / p95 / max | ${a.legit_p50_ms} / ${a.legit_p95_ms} / ${a.legit_max_ms} ms | informational in CI (target p95 < 2500 ms on staging) | ℹ️ |`,
    "",
  );
} else lines.push("Scenario A produced no results.", "");

if (b) {
  const botTotal = b.bot_blocked + b.bot_allowed;
  const blockedPct = botTotal ? ((b.bot_blocked / botTotal) * 100).toFixed(1) : "0";
  lines.push(
    "### Scenario B: one bot (1,000 sign-ups as fast as it can) + 20 real people",
    "| Metric | Result | Pass if | |",
    "|---|---|---|---|",
    `| Bot requests blocked | ${b.bot_blocked} / ${botTotal} (${blockedPct}%) | ≥ 99% | ${tick(Number(blockedPct) >= 99)} |`,
    `| Real people accepted | ${b.legit_sent} / 20 | 20 | ${tick(b.legit_sent === 20)} |`,
    `| Real people told "busy" | ${b.legit_busy} | 0 | ${tick(b.legit_busy === 0)} |`,
    `| Server errors | ${b.server_errors} | 0 | ${tick(b.server_errors === 0)} |`,
    `| Real people latency p95 | ${b.legit_p95_ms} ms | < 3000 ms | ${tick(b.legit_p95_ms < 3000)} |`,
    "",
  );
} else lines.push("Scenario B produced no results.", "");

// Where the time goes: per-step durations the app logs for each accepted sign-up ([signup-timing]).
if (appLog && existsSync(appLog)) {
  const rows = readFileSync(appLog, "utf8").split("\n").filter((l) => l.includes("[signup-timing]"))
    .map((l) => { try { return JSON.parse(l.slice(l.indexOf("{"))); } catch { return null; } }).filter(Boolean);
  if (rows.length) {
    const pct = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };
    lines.push(`### Server-side time per step (${rows.length} accepted sign-ups, both scenarios)`, "| Step | p50 | p95 |", "|---|---|---|");
    for (const k of ["limits", "checks", "supabase", "consent", "total"]) {
      const v = rows.map((r) => r[k]).filter((x) => typeof x === "number");
      if (v.length) lines.push(`| ${k} | ${pct(v, 50)} ms | ${pct(v, 95)} ms |`);
    }
    const overhead = rows.filter((r) => typeof r.total === "number" && typeof r.supabase === "number").map((r) => r.total - r.supabase);
    const p95 = pct(overhead, 95);
    globalThis.__overheadOk = p95 < 1500;
    lines.push(`| **app overhead** (total − supabase) | ${pct(overhead, 50)} ms | ${p95} ms |`, "",
      `**App overhead gate:** p95 ${p95} ms, pass if < 1500 ms ${tick(p95 < 1500)}`, "",
      "_checks_ = Turnstile + leaked-password lookup + strength check, run in parallel. _supabase_ = Supabase Auth sign-up (password hashing).", "");
  }
}
const gateOk = (a?.thresholds_ok ?? false) && (b?.thresholds_ok ?? false) && globalThis.__overheadOk === true;
console.log(lines.join("\n"));
if (process.env.REPORT_GATE) process.exit(gateOk ? 0 : 1);
