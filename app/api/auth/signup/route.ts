// public: JSON sign-up endpoint (same code path as the form, via signUpCore). Used by API clients and the
// load test. SEC-45: JSON only, and cross-site browser requests are refused by Origin check.
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { signUpCore } from "@/app/(auth)/signup/actions";

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(env().APP_ORIGIN).origin) {
    return NextResponse.json({ status: "error", message: "Cross-site request refused." }, { status: 403 });
  }
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ status: "error", message: "Send JSON." }, { status: 415 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ status: "error", message: "Invalid JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ status: "error", message: "Invalid body." }, { status: 400 });
  }
  const result = await signUpCore(body as Record<string, unknown>);
  const code = result.status === "sent" ? 200 : result.status === "busy" ? 429 : 400;
  const res = NextResponse.json(result, { status: code });
  if (result.status === "busy") res.headers.set("Retry-After", String(result.retryAfter));
  return res;
}
