import { defineConfig, devices } from '@playwright/test';
import { E2E_ORIGIN, ORIGIN_PORT, UA } from './e2e/admin/ports';

const port = ORIGIN_PORT;
// A Chromium that is already installed can be used (PLAYWRIGHT_CHROMIUM_PATH).
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = {
  ...devices['Desktop Chrome'],
  ...(executablePath ? { launchOptions: { executablePath } } : {}),
};

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  retries: 0,
  // The CI runs the projects in parts, each with its own report (TC-R1-01-97).
  reporter: [['list'], ['junit', { outputFile: process.env.E2E_JUNIT ?? 'reports/e2e-junit.xml' }]],
  use: {
    baseURL: `http://127.0.0.1:${String(port)}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'admin/**',
      use: browser,
    },
    {
      // The services of the admin console tests (R1-24 D14): PostgreSQL, Redis, the admin group M,
      // the forwarder and the control server. Only the project `admin` needs them (and Docker).
      name: 'admin-setup',
      testDir: 'e2e/admin',
      testMatch: 'services.setup.ts',
      teardown: 'admin-teardown',
    },
    {
      name: 'admin-teardown',
      testDir: 'e2e/admin',
      testMatch: 'services.teardown.ts',
    },
    {
      // The admin console with the admin group: the browser uses the origin of the proxy, which
      // sends /admin/v1/* to M and each other path to next start. The tests share 1 database, so
      // they run one at a time.
      name: 'admin',
      testDir: 'e2e/admin',
      dependencies: ['admin-setup'],
      fullyParallel: false,
      workers: 1,
      use: { ...browser, baseURL: E2E_ORIGIN, userAgent: UA },
    },
  ],
  webServer: {
    // The proxy of 1 origin on 3102 and next start on 3106 (e2e/admin/console-server.ts).
    command: 'node e2e/admin/console-server.ts',
    url: `http://127.0.0.1:${String(port)}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
