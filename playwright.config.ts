import { defineConfig, devices } from '@playwright/test';

/**
 * Browserprüfungen der Redaktion gegen den gebauten Stand (`npm run build`).
 *
 * Die Redaktions-API (Cloudflare Function mit GitHub dahinter) wird in den
 * Tests nachgebildet – geprüft wird die Bedienung im Browser, nicht GitHub.
 * Lokal kann statt des Playwright-Chromiums ein installierter Browser dienen:
 * PW_KANAL=chrome npx playwright test
 */
const PORT = 4329;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    channel: process.env.PW_KANAL || undefined,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.PW_KANAL || undefined } }],
  webServer: {
    command: `npx astro preview --host 127.0.0.1 --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/admin/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
