// Browser tests for TOGETHER (Playwright).
//
//   npm run test:ui                  starts the database and its own dev server on port 3198
//   UI_BASE_URL=http://127.0.0.1:3000 npm run test:ui   tests a server that is already running
//
// Runs in the Microsoft Edge that ships with Windows (channel "msedge"), so no
// browser download is needed. Set PW_CHANNEL=chrome to use Google Chrome.
// Creates throw-away members (…@e2e.together.test) and deletes them again.
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.UI_PORT ?? 3198);
const external = process.env.UI_BASE_URL?.replace(/\/$/, "");
const baseURL = external ?? `http://127.0.0.1:${PORT}`;
const channel = process.env.PW_CHANNEL ?? "msedge";

export default defineConfig({
  testDir: "tests/ui",
  testMatch: /.*\.spec\.mjs$/,
  // One worker: the dev server compiles each page on first visit, and the
  // journeys share it. Parallel runs only make the timing noisy.
  workers: 1,
  fullyParallel: false,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "test-results/ui-report" }]],
  outputDir: "test-results/ui",
  use: {
    baseURL,
    navigationTimeout: 90_000,
    actionTimeout: 20_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Edge"], channel, viewport: { width: 1360, height: 900 } } },
    { name: "mobile", use: { channel, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: devices["Pixel 7"].userAgent }, testMatch: /(pages|v4|live)\.spec\.mjs$/ },
    { name: "ios-webkit", use: { browserName: "webkit", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: devices["iPhone 13"].userAgent }, testMatch: /(pages|v4|live)\.spec\.mjs$/ },
    // The desktop app (desktop/), driven through Electron; see tests/desktop/desktop.spec.mjs.
    { name: "app", testDir: "tests/desktop", testMatch: /desktop\.spec\.mjs$/ },
  ],
  webServer: external
    ? undefined
    : {
        command: "node tests/ui/server.mjs",
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        timeout: 240_000,
        stdout: "ignore",
        stderr: "pipe",
        env: { UI_PORT: String(PORT) },
      },
});
