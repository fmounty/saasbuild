import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env } from "@/lib/env";

/**
 * Rate limits from SECURITY_RULES.md §4. One named limiter per rule ID.
 * Production: Upstash sliding window (shared across all serverless instances).
 * Local/test: in-memory sliding window with identical semantics.
 */
type Window = `${number} ${"s" | "m" | "h" | "d"}`;
type Spec = { limit: number; window: Window; failClosed: boolean };

export const LIMITS = {
  "global:ip": { limit: 300, window: "1 m", failClosed: false }, // SEC-10
  "login:email_ip": { limit: 5, window: "15 m", failClosed: true }, // SEC-11
  "login:ip": { limit: 20, window: "15 m", failClosed: true },
  // Counts FAILED sign-ins per email across all IPs. Never blocks by itself (no lockout DoS);
  // after 3 failures Turnstile is required for that email (LOG-22).
  "login:fail_email": { limit: 1000, window: "15 m", failClosed: true },
  "signup:ip": { limit: 5, window: "1 h", failClosed: true }, // SEC-12
  "signup:global": { limit: 300, window: "1 m", failClosed: true },
  "reset:email": { limit: 3, window: "1 h", failClosed: true }, // SEC-13
  "reset:ip": { limit: 10, window: "1 h", failClosed: true },
  "otp_send:email_min": { limit: 1, window: "60 s", failClosed: true }, // SEC-14
  "otp_send:email": { limit: 5, window: "1 h", failClosed: true },
  "otp_send:ip": { limit: 20, window: "1 h", failClosed: true },
  "verify:user": { limit: 10, window: "15 m", failClosed: true }, // SEC-15
  "verify:email": { limit: 10, window: "15 m", failClosed: true }, // SEC-15 email OTP, keyed email+IP
  "verify:email_any": { limit: 30, window: "15 m", failClosed: true }, // SEC-15 per-account ceiling across all IPs
  "confirm:ip": { limit: 30, window: "15 m", failClosed: true }, // SEC-22 email-link confirmations
  "app:user": { limit: 120, window: "1 m", failClosed: false }, // SEC-16
  "app:workspace": { limit: 600, window: "1 m", failClosed: false }, // SEC-16 per workspace
  "sensitive:user": { limit: 10, window: "1 h", failClosed: true }, // SEC-16: password change, 2FA changes, new recovery codes
  "workspace:create": { limit: 10, window: "1 h", failClosed: true }, // SEC-16: own bucket so it can't block 2FA enrolment (LOG-31)
  "subscribe:ip": { limit: 5, window: "1 h", failClosed: true }, // SEC-19
  "webhook:ip": { limit: 600, window: "1 m", failClosed: false }, // SEC-20: per IP, before the signature check
  "webhook:github": { limit: 1000, window: "1 m", failClosed: false }, // SEC-20
  "ai:workspace": { limit: 10, window: "1 m", failClosed: true }, // SEC-17
} as const satisfies Record<string, Spec>;

export type LimitName = keyof typeof LIMITS;

export type LimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number; // epoch ms
  /** true when the limiter backend was unreachable and we applied the fail-open/closed rule */
  degraded?: boolean;
};

function windowMs(w: Window): number {
  const [n, unit] = w.split(" ") as [string, "s" | "m" | "h" | "d"];
  return Number(n) * { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit];
}

// ---------- in-memory (local + tests) ----------
const memory = new Map<string, number[]>();
export function __resetMemoryLimiter() {
  memory.clear();
  breachSeen.clear();
}
/** §4: every breach goes to the audit log (no keys stored: they hold emails/IPs). Fire-and-forget. */
const breachSeen = new Map<string, number>(); // in-memory only; keys never leave the process
function recordBreach(name: LimitName, key: string) {
  // SEC-35: one audit row per client per window, so a flood of blocked requests can't flood audit_log.
  const now = Date.now();
  const k = `${name}:${key}`;
  if ((breachSeen.get(k) ?? 0) > now) return;
  breachSeen.set(k, now + windowMs(LIMITS[name].window));
  if (breachSeen.size > 10_000) for (const [kk, exp] of breachSeen) if (exp <= now) breachSeen.delete(kk);
  const write = () => import("@/lib/audit").then((m) => m.audit(`ratelimit.${name}`)).catch(() => {});
  // Inside a request, after() keeps the write alive past the response on Vercel; elsewhere (tests) just fire it.
  import("next/server")
    .then(({ after }) => {
      try {
        after(write);
      } catch {
        void write();
      }
    })
    .catch(() => void write());
}

function memoryLimit(name: LimitName, key: string, now = Date.now()): LimitResult {
  const spec = LIMITS[name];
  const span = windowMs(spec.window);
  const k = `${name}:${key}`;
  const hits = (memory.get(k) ?? []).filter((t) => t > now - span);
  const success = hits.length < spec.limit;
  if (success) hits.push(now);
  else recordBreach(name, key);
  memory.set(k, hits);
  return { success, limit: spec.limit, remaining: Math.max(0, spec.limit - hits.length), reset: (hits[0] ?? now) + span };
}

// ---------- Upstash (staging + production) ----------
let limiters: Map<LimitName, Ratelimit> | undefined;
function upstash(name: LimitName): Ratelimit | undefined {
  const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = env();
  if (!url || !token) return undefined;
  limiters ??= new Map();
  let rl = limiters.get(name);
  if (!rl) {
    const spec: Spec = LIMITS[name];
    rl = new Ratelimit({
      redis: new Redis({ url, token }),
      limiter: Ratelimit.slidingWindow(spec.limit, spec.window),
      prefix: `rl:${name}`,
      analytics: false,
      timeout: 1000,
    });
    limiters.set(name, rl);
  }
  return rl;
}

/** How many hits are already recorded in the window, without adding one. */
export async function used(name: LimitName, key: string): Promise<number> {
  const rl = upstash(name);
  if (!rl) {
    const span = windowMs(LIMITS[name].window);
    return (memory.get(`${name}:${key}`) ?? []).filter((t) => t > Date.now() - span).length;
  }
  try {
    const { remaining } = await rl.getRemaining(key);
    return LIMITS[name].limit - remaining;
  } catch {
    return LIMITS[name].failClosed ? LIMITS[name].limit : 0;
  }
}

export async function limit(name: LimitName, key: string): Promise<LimitResult> {
  const rl = upstash(name);
  if (!rl) return memoryLimit(name, key);
  try {
    const r = await rl.limit(key);
    if (!r.success) recordBreach(name, key);
    return { success: r.success, limit: r.limit, remaining: r.remaining, reset: r.reset };
  } catch {
    // Backend down: auth endpoints fail closed, everything else fails open (SECURITY_RULES §4).
    const spec = LIMITS[name];
    return { success: !spec.failClosed, limit: spec.limit, remaining: 0, reset: Date.now() + 60_000, degraded: true };
  }
}

/** Check several limits; the first failure wins. All are counted so attackers can't probe one at a time. */
export async function limitAll(checks: [LimitName, string][]): Promise<LimitResult & { name?: LimitName }> {
  const results = await Promise.all(checks.map(([n, k]) => limit(n, k)));
  const failedAt = results.findIndex((r) => !r.success);
  if (failedAt === -1) return results[0] ?? { success: true, limit: 0, remaining: 0, reset: Date.now() };
  return { ...results[failedAt]!, name: checks[failedAt]![0] };
}

/**
 * Check limits in order and stop at the first failure, so later (shared) buckets only count requests
 * that passed the earlier (per-client) ones. Used for site-wide circuit breakers: otherwise one bot's
 * blocked requests would use up everyone's allowance (found by the load test, TESTING §5).
 */
export async function limitInOrder(checks: [LimitName, string][]): Promise<LimitResult & { name?: LimitName }> {
  let last: LimitResult = { success: true, limit: 0, remaining: 0, reset: Date.now() };
  for (const [name, key] of checks) {
    last = await limit(name, key);
    if (!last.success) return { ...last, name };
  }
  return last;
}

export function retryAfterSeconds(r: LimitResult): number {
  return Math.max(1, Math.ceil((r.reset - Date.now()) / 1000));
}
