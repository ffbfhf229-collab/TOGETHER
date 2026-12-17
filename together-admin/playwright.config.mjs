// Browser tests for TOGETHER ADMIN (Playwright).
//
//   npm run test:admin-ui      (from 04_APP) or   npm run test:ui   (from together-admin)
//
// Global setup creates a throw-away database (together_admin_test), fake Stripe/Render/GitHub
// servers and an admin dev server on port 3195, and removes them afterwards. The real
// database and real providers are never touched. Runs in the Edge that ships with Windows;
// set PW_CHANNEL=chrome to use Google Chrome.
import { defineConfig, devices } from "@playwright/test";
import { UI_PORT } from "./tests/ui/global-setup.mjs";

const channel = process.env.PW_CHANNEL ?? "msedge";

export default defineConfig({
  testDir: "tests/ui",
  testMatch: /.*\.spec\.mjs$/,
  globalSetup: "./tests/ui/global-setup.mjs",
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  retries: 0,
  reporter: [["list"]],
  outputDir: "test-results/ui",
  use: {
    baseURL: `http://127.0.0.1:${UI_PORT}`,
    navigationTimeout: 90_000,
    actionTimeout: 20_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Edge"], channel, viewport: { width: 1360, height: 900 } } }],
});
