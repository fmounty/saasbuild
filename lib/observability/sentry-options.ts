import type { DataCollection } from "@sentry/core";
import { scrubEvent, scrubSpan } from "./scrub";

/** Shared, privacy-first Sentry options for client, server and edge (DAT-06, COMPLIANCE §1). */
export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN || undefined; // unset → Sentry stays off

export const dataCollection: DataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent", "referer", "content-type", "accept-language"] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  genAI: { inputs: false, outputs: false }, // never send prompts or AI output (SEC-53)
};

export const commonOptions = {
  dsn: SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.APP_ENV ?? "local",
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  enableLogs: true,
  sendDefaultPii: false,
  dataCollection,
  beforeSend: <E extends object>(event: E) => scrubEvent(event),
  // Sentry 11 streams spans by default and IGNORES beforeSendTransaction, so traces are scrubbed per span here.
  traceLifecycle: "stream" as const,
  beforeSendSpan: scrubSpan,
  beforeSendLog: <L extends object>(log: L) => scrubEvent(log),
};
