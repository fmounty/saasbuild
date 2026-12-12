"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/** Last-resort error page. Plain, accessible, and reports the error (scrubbed) to Sentry. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <html lang="en-GB">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "4rem 1.5rem", maxWidth: 560, margin: "0 auto" }}>
        <main>
          <h1>Something went wrong</h1>
          <p>Please try again. If it keeps happening, email us and quote the reference below.</p>
          <p>{error.digest && <small>Reference: {error.digest}</small>}</p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 1rem" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
