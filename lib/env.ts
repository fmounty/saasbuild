import "server-only";
import { z } from "zod";

/**
 * Server-side environment, validated once. Nothing here is ever exposed to the browser (SEC-02/03).
 * Note there are deliberately NO `NEXT_PUBLIC_SUPABASE_*` variables: the browser never talks to Supabase (LOG-02).
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
  APP_ORIGIN: z.url().default("http://localhost:3000"),

  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SECRET_KEY: z.string().min(20).optional(), // admin client only

  UPSTASH_REDIS_REST_URL: z.url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  TURNSTILE_SECRET_KEY: z.string().optional(),
  IP_HASH_SALT: z.string().min(16).default("dev-only-salt-change-me"),

  /** Staging-only: HMAC secret that lets the load test bypass per-IP limits (TESTING.md §5). */
  LOADTEST_BYPASS_SECRET: z.string().min(32).optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.parse(process.env);
  if (parsed.APP_ENV === "production") {
    if (parsed.LOADTEST_BYPASS_SECRET) throw new Error("LOADTEST_BYPASS_SECRET must not be set in production");
    if (!parsed.SUPABASE_SECRET_KEY) throw new Error("SUPABASE_SECRET_KEY is required in production (IP forwarding SEC-21, audit SEC-35)");
    if (!parsed.UPSTASH_REDIS_REST_URL) throw new Error("Rate limiting requires Upstash in production (SEC-10)");
    if (!parsed.TURNSTILE_SECRET_KEY) throw new Error("Turnstile is required in production (SEC-12)");
    if (parsed.IP_HASH_SALT === "dev-only-salt-change-me") throw new Error("Set IP_HASH_SALT in production");
  }
  cached = parsed;
  return parsed;
}
