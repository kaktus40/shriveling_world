/*
 * Browser smoke configuration for the Vue shell. The preview server is the
 * same production build that users will load, and the test keeps one small
 * deterministic scenario for every scaffold change.
 */

import { defineConfig, devices } from "@playwright/test";

/** Playwright configuration for the first browser-level acceptance checks. */
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          executablePath:
            process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? "/usr/bin/chromium",
          args: ["--enable-unsafe-webgpu"],
        },
      },
    },
  ],
  webServer: {
    command:
      "VITE_ENABLE_SMOKE_HOOK=true npm run build && npm run preview -- --host 127.0.0.1",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
