/** Shared result shape for auth Server Actions. Messages are generic by design (no enumeration). */
export type FormState =
  | { status: "idle" }
  | { status: "error"; message: string; field?: string; needsCaptcha?: boolean }
  | { status: "busy"; retryAfter: number }
  | { status: "ok"; message?: string };

export const idle: FormState = { status: "idle" };
export const busy = (retryAfter: number): FormState => ({ status: "busy", retryAfter });
export const fail = (message: string, field?: string, needsCaptcha?: boolean): FormState => ({
  status: "error",
  message,
  field,
  needsCaptcha,
});
