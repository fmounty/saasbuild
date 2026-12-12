import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

/**
 * cacheComponents / partial prerendering are OFF on purpose: a nonce-based CSP (SEC-43) needs every
 * page rendered per request, and Next.js documents PPR as incompatible with nonces. Public changelog
 * pages will get CDN caching at the edge instead (ARCHITECTURE §10).
 */
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Legal pages read docs/legal at runtime; ship those files with the server bundle.
  outputFileTracingIncludes: { "/*": ["./docs/legal/**"] },
  reactStrictMode: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withSentryConfig(nextConfig, {
  org: "mergeletter",
  project: "mergeletter-web",
  silent: !process.env.CI,
  authToken: process.env.SENTRY_AUTH_TOKEN, // source maps upload only when the token is set (Vercel env)
  widenClientFileUpload: true,
  telemetry: false,
});
