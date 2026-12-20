import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

// Use a per-run client IP so E2E attempts do not collide with previous runs
// or with each other across the shared rate-limit store.
const testClientIp = `127.0.0.${1 + Math.floor(Math.random() * 254)}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
      },
    },
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
      },
    },
    {
      name: "webkit",
      use: {
        ...devices["Desktop Safari"],
      },
    },
  ],
  use: {
    baseURL: "https://127.0.0.1:3101",
    headless: true,
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    extraHTTPHeaders: {
      "x-forwarded-for": testClientIp,
    },
  },
  webServer: [
    {
      command:
        "npm run build && node --import ./e2e/fake-gemini.mjs ./node_modules/next/dist/bin/next start -p 3100 -H 127.0.0.1",
      url: "http://127.0.0.1:3100/login",
      timeout: 300_000,
      reuseExistingServer: false,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        TRUST_PROXY: "1",
        NODE_ENV: "production",
        APP_URL: "https://app.localhost:3101",
      },
    },
    {
      command: "node ./e2e/https-proxy.mjs",
      url: "https://127.0.0.1:3101/login",
      ignoreHTTPSErrors: true,
      timeout: 30_000,
      reuseExistingServer: false,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});