#!/usr/bin/env node
// Turns k6 JSON summaries into the markdown table used in tests/load/reports/ (TESTING.md §5).
import { existsSync, readFileSync } from "node:fs";

const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);
const [burstFile, botFile] = process.argv.slice(2);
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
    `| Latency p50 / p95 / max | ${a.legit_p50_ms} / ${a.legit_p95_ms} / ${a.legit_max_ms} ms | p95 < 2500 ms | ${tick(a.legit_p95_ms < 2500)} |`,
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

console.log(lines.join("\n"));
