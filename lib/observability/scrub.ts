/**
 * DAT-06: last line of defence before an event leaves for Sentry. Removes emails, bearer/JWT/API tokens,
 * one-time codes in URLs, and IP addresses from every string in the event, recursively.
 * Pure function so it can be unit-tested.
 */
const PATTERNS: [RegExp, string][] = [
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  [/[A-Z0-9._%+-]+%40[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"], // percent-encoded (jo%40example.com)
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[jwt]"],
  [/\b(sb_(secret|publishable)_[A-Za-z0-9_-]+)\b/g, "[supabase-key]"],
  [/\b(sk|rk|re)_[A-Za-z0-9_-]{16,}\b/g, "[api-key]"],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[token]"],
  [/((?:^|[?&])(token_hash|token|code|access_token|refresh_token|next)=)[^&#\s]+/gi, "$1[filtered]"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]"],
  [/\b[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){4,7}\b/gi, "[ip]"],
  // compressed IPv6 (2001:db8::1, fe80::1, ::1)
  [/(?<![\w:])(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?(?![\w:])|(?<![\w:])::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?(?![\w:])/gi, "[ip]"],
];

export function scrubString(s: string): string {
  return PATTERNS.reduce((acc, [re, rep]) => acc.replace(re, rep), s);
}

const DROP_KEYS = /^(password|new_password|recovery_code|code|token|token_hash|access_token|refresh_token|apikey|api_key|secret|authorization|cookie|cookies|set-cookie|email|ip_address|query_string|data|cf-turnstile-response|x-loadtest-sig|x-loadtest-client|sb-forwarded-for|x-forwarded-for|x-real-ip)$/i;

export function scrubValue<T>(value: T, depth = 0): T {
  if (value == null) return value;
  if (depth > 12) return "[truncated]" as T; // fail CLOSED on very deep structures
  if (typeof value === "string") return scrubString(value) as T;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1)) as T;
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = DROP_KEYS.test(k) ? "[filtered]" : scrubValue(v, depth + 1);
    }
    return out as T;
  }
  return value;
}

/** For Sentry's beforeSend / beforeSendLog hooks (spans: see scrubSpan). */
export function scrubEvent<E extends object>(event: E): E {
  const e = scrubValue(event) as E & { user?: unknown; request?: { cookies?: unknown; data?: unknown } };
  delete e.user; // never send user identity (DAT-06)
  if (e.request) {
    delete e.request.cookies;
    delete e.request.data;
  }
  return e;
}

/**
 * DAT-06 for traces: Sentry 11 streams spans and ignores beforeSendTransaction, so spans are scrubbed here.
 * A span can't be dropped from this hook, so the shape is kept:
 * - attributes whose key names something sensitive are removed (incl. all user.* / enduser.*, SQL text, AI I/O)
 * - every other string, and the span name, loses its whole query string and fragment, then is pattern-scrubbed
 * - if scrubbing throws, a stripped-down span is returned (Sentry would otherwise send the original: fail closed)
 */
const SENSITIVE_ATTR = /(cookie|authorization|password|secret|token(?!s\b)|apikey|api_key|^user\.|\.user\.|^enduser\.|client\.address|client_ip|ip_address|url\.query|http\.query|query_string|forwarded|x-real-ip|turnstile|loadtest|request\.body|response\.body|db\.statement|db\.query\.(text|parameter)|url\.fragment|messages)/i;

/** gen_ai.* is allow-listed (SEC-53): only metadata and cost metrics survive; any content attribute is dropped. */
const GEN_AI_ALLOWED = /^gen_ai\.(system|operation\.name|request\.(model|max_tokens|temperature|top_p)|response\.(model|id|finish_reasons)|usage\.[a-z_]+)$/;
const isBlockedGenAi = (k: string) => k.startsWith("gen_ai.") && !GEN_AI_ALLOWED.test(k);

/** Remove whole query strings and fragments from URLs/paths in free text (keeps the path for debugging). */
export function stripQuery(s: string): string {
  return s.replace(/\?[^\s#"']*/g, "?[filtered]").replace(/#[^\s"']+/g, "");
}

/** Strings anywhere in an attribute value (plain, arrays, or AttributeObjects like { value, unit }) are stripped too. */
const scrubAttrValue = (v: unknown, depth = 0): unknown => {
  if (depth > 6) return "[truncated]"; // fail closed
  if (typeof v === "string") return scrubString(stripQuery(v));
  if (Array.isArray(v)) return v.map((x) => scrubAttrValue(x, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!DROP_KEYS.test(k)) out[k] = scrubAttrValue(x, depth + 1);
    return out;
  }
  return v;
};

export function scrubAttributes<A extends Record<string, unknown> | undefined>(attrs: A): A {
  if (!attrs || typeof attrs !== "object") return attrs;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(attrs)) {
    const last = k.split(".").pop() ?? k;
    if (isBlockedGenAi(k) || SENSITIVE_ATTR.test(k) || DROP_KEYS.test(last)) continue;
    out[k] = scrubAttrValue(v);
  }
  return out as A;
}

export function scrubSpan<S extends { name?: unknown; attributes?: Record<string, unknown>; links?: unknown }>(span: S): S {
  try {
    const links = Array.isArray(span.links)
      ? span.links.map((l: { attributes?: Record<string, unknown> }) => ({ ...l, attributes: scrubAttributes(l.attributes) }))
      : span.links;
    return {
      ...span,
      name: typeof span.name === "string" ? scrubString(stripQuery(span.name)) : span.name,
      attributes: scrubAttributes(span.attributes),
      links,
    };
  } catch {
    // Fail closed: keep only the structural fields Sentry needs, never the original name or attributes.
    const keep: Record<string, unknown> = {};
    for (const k of ["trace_id", "span_id", "parent_span_id", "start_timestamp", "end_timestamp", "status", "is_segment"]) {
      try { keep[k] = (span as Record<string, unknown>)[k]; } catch { /* unreadable: leave out */ }
    }
    return { ...keep, name: "[scrub failed]", attributes: {} } as unknown as S;
  }
}
