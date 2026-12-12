// public: JSON sign-up endpoint (same code path as the form, via signUpCore). Used by API clients and the
// load test. SEC-45: JSON only, and cross-site browser requests are refused by Origin check.
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { signUpCore } from "@/lib/auth/signup";

const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } }); // LOG-08

export async function POST(req: NextRequest) {
  // SEC-45: off in production unless deliberately enabled (it exists for API clients and the load test).
  if (env().APP_ENV === "production" && process.env.ENABLE_SIGNUP_API !== "1") {
    return json({ status: "error", message: "Not found." }, 404);
  }
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(env().APP_ORIGIN).origin) {
    return json({ status: "error", message: "Cross-site request refused." }, 403);
  }
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return json({ status: "error", message: "Send JSON." }, 415);
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ status: "error", message: "Invalid JSON." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ status: "error", message: "Invalid body." }, 400);
  }
  const result = await signUpCore(body as Record<string, unknown>);
  const code = result.status === "sent" ? 200 : result.status === "busy" ? 429 : 400;
  return json(result, code, result.status === "busy" ? { "Retry-After": String(result.retryAfter) } : {});
}
