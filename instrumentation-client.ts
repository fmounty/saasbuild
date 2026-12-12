import * as Sentry from "@sentry/nextjs";
import { commonOptions } from "@/lib/observability/sentry-options";

// No Session Replay and no feedback widget: they'd record what people type and see (DAT-06).
Sentry.init({ ...commonOptions });

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
