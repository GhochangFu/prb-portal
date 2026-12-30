import { defineConfig, devices } from '@playwright/test';
import { E2E_GUIDES_DIR } from './e2e/guides-dir';
import { API_PORT, E2E_ORIGIN, FILES_ORIGIN, PORTAL_PORT } from './e2e/profile/proxy';

const port = PORTAL_PORT;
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
      testIgnore: ['profile/**', 'account/**'],
      use: browser,
    },
    {
      // The services of the profile tests: PostgreSQL, Redis, the candidate group C, the OTP
      // service, the notification worker and the proxy of 1 origin (planner decisions P16, P17).
      // Only the project `profile` needs them (and Docker).
      name: 'profile-setup',
      testDir: 'e2e/profile',
      testMatch: 'services.setup.ts',
      teardown: 'profile-teardown',
    },
    {
      name: 'profile-teardown',
      testDir: 'e2e/profile',
      testMatch: 'services.teardown.ts',
    },
    {
      // The profile screens (R1-12): the browser uses the origin of the proxy, which sends
      // /candidate/v1/* to C and each other path to next start. The tests share 1 database, so
      // they run one at a time.
      name: 'profile',
      testDir: 'e2e/profile',
      dependencies: ['profile-setup'],
      fullyParallel: false,
      workers: 1,
      use: { ...browser, baseURL: E2E_ORIGIN },
    },
    {
      // The account screens (R1-44). The same services as the project `profile`.
      name: 'account',
      testDir: 'e2e/account',
      dependencies: ['profile-setup'],
      fullyParallel: false,
      workers: 1,
      use: { ...browser, baseURL: E2E_ORIGIN },
    },
  ],
  webServer: {
    // next start, with its output in PORTAL_LOG (the logs of the portal for the account tests).
    command: `node e2e/portal-server.ts ${String(port)}`,
    url: `http://127.0.0.1:${String(port)}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    // The server pages of the portal call C at this origin (planner decision P16). The CSP of the
    // portal adds the origin of the file store S (R1-15).
    env: {
      CANDIDATE_API_URL: `http://127.0.0.1:${String(API_PORT)}`,
      FILES_S3_PUBLIC_ENDPOINT: FILES_ORIGIN,
      // A test sets the clock and sees the result at the next load (R1-97 D-8). After a failed
      // request the copy still serves.
      PUBLIC_DRIVES_COPY_SECONDS: '0',
      // The guide script writes the guide of the test drive here (R1-144).
      GUIDES_DIR: E2E_GUIDES_DIR,
      // The Bengali tests stay (R1-151). The tests with the setting off start their own server.
      PORTAL_BENGALI: '1',
    },
  },
});
