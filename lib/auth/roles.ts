export const ROLES = ["viewer", "editor", "owner"] as const;
export type Role = (typeof ROLES)[number];

/** True when `actual` is at least `min` (viewer < editor < owner). Mirrors the DB enum order. */
export function roleAtLeast(actual: string | null | undefined, min: Role): boolean {
  const a = ROLES.indexOf(actual as Role);
  return a !== -1 && a >= ROLES.indexOf(min);
}

export class AuthzError extends Error {
  constructor(
    public readonly code: "unauthenticated" | "mfa_required" | "mfa_enrolment_required" | "forbidden",
    message = code,
  ) {
    super(message);
    this.name = "AuthzError";
  }
}
