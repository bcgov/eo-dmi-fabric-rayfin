import { defineConfig, devices } from '@playwright/test';

/**
 * Browser regression and accessibility tests (e2e/).
 *
 * By default this builds the production frontend into dist-e2e and serves it
 * with `vite preview`; the tests answer backend, geocoder and map-tile calls
 * themselves (see e2e/support/fixtures.ts), so no Fabric workspace is needed.
 * Set E2E_BASE_URL to test an app that is already being served.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:4173';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    locale: 'en-CA',
    timezoneId: 'America/Vancouver',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@responsive/u },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npm run e2e:serve',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
