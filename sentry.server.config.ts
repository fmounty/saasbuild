import * as Sentry from "@sentry/nextjs";
import { commonOptions } from "@/lib/observability/sentry-options";

Sentry.init({ ...commonOptions });
