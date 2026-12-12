import "server-only";
import { hash, verify } from "@node-rs/argon2";

/**
 * LOG-32: 10 single-use recovery codes, shown once, stored only as argon2id hashes.
 * Format XXXX-XXXX-XXXX from an alphabet with no look-alike characters (no 0/O, 1/I/L).
 * 12 chars × log2(31) ≈ 59 bits each; brute force is also capped by SEC-15 rate limits.
 */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_COUNT = 10;

export function generateCode(): string {
  const out: string[] = [];
  // Rejection sampling keeps the distribution uniform.
  while (out.length < 12) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b! < 248) out.push(ALPHABET[b! % ALPHABET.length]!);
  }
  return `${out.slice(0, 4).join("")}-${out.slice(4, 8).join("")}-${out.slice(8).join("")}`;
}

export function generateCodes(n = CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < n) codes.add(generateCode());
  return [...codes];
}

/** Accept what people actually type: any case, spaces or dashes in any place. */
export function normalizeCode(input: string): string | null {
  const c = input.toUpperCase().replace(/[\s-]/g, "");
  if (c.length !== 12 || [...c].some((ch) => !ALPHABET.includes(ch))) return null;
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

const ARGON = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const; // OWASP minimum for argon2id

export const hashCode = (code: string) => hash(code, ARGON);
export const verifyCode = (stored: string, code: string) => verify(stored, code).catch(() => false);
