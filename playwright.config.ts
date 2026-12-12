import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // CI installs Playwright's Chromium; sandboxes without network can point at a system Chrome.
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "reduced-motion", use: { ...devices["Desktop Chrome"], contextOptions: { reducedMotion: "reduce" } } },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    env: {
      SUPABASE_URL: process.env.SUPABASE_URL ?? "http://127.0.0.1:54321",
      SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_test_key_000000",
      ...(process.env.SUPABASE_SECRET_KEY ? { SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY } : {}),
      APP_ENV: "local",
      // Cloudflare's official always-pass TEST site key, so the widget renders and tests can see when it's required.
      TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
      APP_ORIGIN: `http://localhost:${PORT}`,
    },
  },
});
