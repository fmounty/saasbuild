// k6 load test for TESTING.md §5. Run against STAGING-mode servers only (never production).
//   SCENARIO=burst  → 100 different people sign up in the same second
//   SCENARIO=bot    → one bot hammers sign-up while 20 real people sign up alongside it
// Real people carry an HMAC-signed x-loadtest-client header (accepted only when APP_ENV=staging),
// so the app treats them as distinct clients. The bot sends no header, so it's one client.
import http from "k6/http";
import crypto from "k6/crypto";
import { check } from "k6";
import { Counter, Trend } from "k6/metrics";

const BASE = __ENV.BASE_URL || "http://localhost:3100";
const SECRET = __ENV.LOADTEST_BYPASS_SECRET;
const RUN = __ENV.RUN_ID || String(Date.now());
const SCENARIO = __ENV.SCENARIO || "burst";

const sent = new Counter("signup_sent");
const busy = new Counter("signup_busy");
const rejected = new Counter("signup_rejected");
const serverErrors = new Counter("server_errors");
const legitLatency = new Trend("legit_latency", true);
const botBlocked = new Counter("bot_blocked");
const botAllowed = new Counter("bot_allowed");

const WORDS = ["violet", "tram", "oyster", "lantern", "amber", "kettle", "meadow", "copper", "harbour", "quill", "saffron", "glacier"];
function passphrase() {
  const pick = () => WORDS[Math.floor(Math.random() * WORDS.length)];
  return `${pick()} ${pick()} ${pick()} ${pick()} ${Math.floor(Math.random() * 1e6)}`;
}

function signup(email, clientId) {
  const headers = { "Content-Type": "application/json" };
  if (clientId) {
    const ts = String(Date.now());
    headers["x-loadtest-client"] = clientId;
    headers["x-loadtest-ts"] = ts;
    headers["x-loadtest-sig"] = crypto.hmac("sha256", SECRET, `${clientId}.${ts}`, "hex");
  }
  // Cloudflare's documented dummy token, accepted by the always-pass test secret.
  const body = JSON.stringify({ email, password: passphrase(), terms: "on", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX" });
  return http.post(`${BASE}/api/auth/signup`, body, { headers, timeout: "30s", tags: { kind: clientId ? "legit" : "bot" } });
}

function record(res, legit) {
  if (res.status >= 500 || res.status === 0) serverErrors.add(1);
  let status = "unknown";
  try { status = res.json("status"); } catch { /* non-JSON */ }
  if (legit) {
    legitLatency.add(res.timings.duration);
    if (status === "sent") sent.add(1);
    else if (status === "busy") busy.add(1);
    else {
      rejected.add(1);
      if (__ITER === 0 && __VU <= 3) console.warn(`rejected (${res.status}): ${res.body && String(res.body).slice(0, 200)}`);
    }
  } else if (res.status === 429 || res.status === 400) botBlocked.add(1);
  else botAllowed.add(1);
  return status;
}

export const options = SCENARIO === "burst"
  ? {
      scenarios: {
        burst: { executor: "per-vu-iterations", vus: 100, iterations: 1, maxDuration: "90s", exec: "legitUser" },
      },
      // End-to-end latency is informational in CI: Supabase Auth's password hashing shares one runner with
      // the database, the app and k6. The app-overhead gate is checked from the app's own timings (report).
      thresholds: {
        server_errors: ["count==0"],
        signup_sent: ["count==100"],
      },
    }
  : {
      scenarios: {
        bot: { executor: "per-vu-iterations", vus: 1, iterations: 1000, maxDuration: "120s", exec: "bot" },
        legit: { executor: "per-vu-iterations", vus: 20, iterations: 1, startTime: "3s", maxDuration: "90s", exec: "legitUser" },
      },
      thresholds: {
        server_errors: ["count==0"],
        signup_sent: ["count==20"],
        legit_latency: ["p(95)<3000"],
      },
    };

export function legitUser() {
  const id = `${SCENARIO}-${RUN}-${__VU}`;
  const res = signup(`lt-${id}@example.com`, `vu-${id}`.slice(0, 64));
  const status = record(res, true);
  check(res, { "legit sign-up accepted": () => status === "sent" });
}

export function bot() {
  const res = signup(`bot-${RUN}-${__ITER}@example.com`, null);
  record(res, false);
}

export function handleSummary(data) {
  const m = (k) => data.metrics[k]?.values ?? {};
  const out = {
    scenario: SCENARIO,
    legit_sent: m("signup_sent").count ?? 0,
    legit_busy: m("signup_busy").count ?? 0,
    legit_rejected: m("signup_rejected").count ?? 0,
    server_errors: m("server_errors").count ?? 0,
    legit_p50_ms: Math.round(m("legit_latency").med ?? 0),
    legit_p95_ms: Math.round(m("legit_latency")["p(95)"] ?? 0),
    legit_max_ms: Math.round(m("legit_latency").max ?? 0),
    bot_blocked: m("bot_blocked").count ?? 0,
    bot_allowed: m("bot_allowed").count ?? 0,
    thresholds_ok: Object.values(data.metrics).every((x) => !x.thresholds || Object.values(x.thresholds).every((t) => t.ok)),
  };
  return { [`tests/load/results-${SCENARIO}.json`]: JSON.stringify(out, null, 2), stdout: JSON.stringify(out, null, 2) + "\n" };
}
