import { defineConfig, devices } from '@playwright/test';

// Assumes the local Supabase stack is running (`corepack pnpm@9.15.0 db:status`) and
// apps/dashboard/.env.local exists (`corepack pnpm@9.15.0 dev:env`).
export default defineConfig({
  testDir: './e2e',
  // Builds apps/screen/dist (the TV page) for the preview and the hub agent.
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
  },
  projects: [
    // The default run: Playwright's own headless Chromium, which cannot encode H.264.
    { name: 'chromium', testIgnore: /variant-encode\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    // Only the real phone-variant encode, in installed Google Chrome (H.264 and AAC encoders).
    // Run it with: playwright test --project=chrome-encode (see README).
    { name: 'chrome-encode', testMatch: /variant-encode\.spec\.ts/, use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: 'corepack pnpm@9.15.0 exec next dev -p 3000',
    url: 'http://localhost:3000/login',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
