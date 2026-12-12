import type { NextConfig } from "next";

/**
 * cacheComponents / partial prerendering are OFF on purpose: a nonce-based CSP (SEC-43) needs every
 * page rendered per request, and Next.js documents PPR as incompatible with nonces. Public changelog
 * pages will get CDN caching at the edge instead (ARCHITECTURE §10).
 */
const nextConfig: NextConfig = {
  poweredByHeader: false,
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

export default nextConfig;
