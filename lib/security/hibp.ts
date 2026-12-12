import "server-only";

/**
 * LOG-13: breach check against Have I Been Pwned's Pwned Passwords range API (k-anonymity).
 * Only the first 5 hex chars of the SHA-1 hash leave our server; responses are padded.
 * Free and keyless. Supabase's built-in equivalent needs the Pro plan.
 */
const ENDPOINT = "https://api.pwnedpasswords.com/range/";

export type BreachResult = { breached: boolean; count: number } | { breached: null; error: string };

export async function sha1Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function findSuffix(body: string, suffix: string): number {
  for (const line of body.split("\n")) {
    const [s, c] = line.trim().split(":");
    if (s === suffix) return Number.parseInt(c ?? "0", 10);
  }
  return 0;
}

export async function checkBreached(
  password: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 2500,
): Promise<BreachResult> {
  const hash = await sha1Hex(password);
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  try {
    const res = await fetchImpl(ENDPOINT + prefix, {
      headers: { "Add-Padding": "true", "User-Agent": "Mergeletter-password-check" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return { breached: null, error: `hibp_status_${res.status}` };
    const count = findSuffix(await res.text(), suffix); // padded entries have count 0
    return { breached: count > 0, count };
  } catch (e) {
    return { breached: null, error: e instanceof Error ? e.name : "hibp_error" };
  }
}
