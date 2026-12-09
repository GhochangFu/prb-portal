import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// The acceptance candidates of the 4 drives in headless Chromium, in 2 time zones (TC-R1-10-37).
// Each project has its own provider: the time zone and the locale are Playwright context options.
// `pnpm test` and `pnpm test:ci` do not use this file.

// A Chromium that is already installed can be used (PLAYWRIGHT_CHROMIUM_PATH), as apps/portal.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const launchOptions = executablePath ? { executablePath } : {};

function zoneProject(name: string, file: string, timezoneId: string, locale: string) {
  return {
    // zod comes through @prb/rules (the build of @prb/drives imports it).
    optimizeDeps: { include: ['@prb/rules > zod'] },
    test: {
      name,
      include: [file],
      browser: {
        enabled: true,
        headless: true,
        screenshotFailures: false,
        provider: playwright({ launchOptions, contextOptions: { timezoneId, locale } }),
        instances: [{ browser: 'chromium' as const }],
      },
    },
  };
}

export default defineConfig({
  test: {
    projects: [
      zoneProject('chromium-kolkata', 'browser/kolkata.browser.test.ts', 'Asia/Kolkata', 'en-IN'),
      zoneProject('chromium-utc', 'browser/utc.browser.test.ts', 'UTC', 'en-IN'),
    ],
  },
});
