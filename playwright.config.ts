/**
 * Playwright E2E Configuration for Nusantara Wealth.
 * Run with: npx playwright test (requires @playwright/test installed).
 */
export default {
  testDir: './e2e',
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile-chrome',
      use: { viewport: { width: 390, height: 844 } },
    },
  ],
};
