import * as Sentry from "@sentry/nextjs";
import { commonOptions } from "@/lib/observability/sentry-options";

// Browser: errors only. No performance tracing, Session Replay or feedback widget: they'd record what people
// do, and tracing isn't covered by the cookie policy (COMPLIANCE §2, DAT-16). Server-side tracing stays on.
Sentry.init({ ...commonOptions, tracesSampleRate: 0 });

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
