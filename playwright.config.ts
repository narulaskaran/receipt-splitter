import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for e2e tests
 *
 * This config is used when running `npx playwright test` for the e2e tests
 * in the ./e2e directory. The standalone screenshot harness script
 * (scripts/screenshot-harness.js) does not use this config.
 *
 * @see https://playwright.dev/docs/test-configuration
 */
const port = process.env.PORT || '3000';
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
