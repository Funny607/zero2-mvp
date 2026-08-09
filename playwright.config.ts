import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.ZERO2_BROWSER_BASE_URL?.trim()
  || 'http://127.0.0.1:8080';

export default defineConfig({
  testDir: './e2e/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  outputDir: 'test-results/browser-acceptance',
  reporter: [
    ['line'],
    ['./scripts/browser-acceptance-reporter.mjs'],
  ],
  use: {
    baseURL,
    headless: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'off',
    video: 'off',
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        browserName: 'chromium',
      },
    },
  ],
});
