// The checks of the e2e harness of the admin console (R1-24 Task 6): the build output, the cookie
// of the test origin and the clock of the admin group M.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures';
import { T0 } from './ports';

const STATIC_DIR = fileURLToPath(new URL('../../.next/static', import.meta.url));

// The files of the folder and its subfolders.
function filesOf(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesOf(path) : [path];
  });
}

test('TC-R1-24-02 (build) the static files have no setting and no cookie code', () => {
  const files = filesOf(STATIC_DIR);
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const text = readFileSync(file, 'latin1');
    for (const value of [
      'ADMIN_API_URL',
      'api-internal.test',
      '127.0.0.1:3108',
      'document.cookie',
    ]) {
      expect(text.includes(value), `${file} contains ${value}`).toBe(false);
    }
  }
});

test('harness: Chromium keeps the Secure __Host- cookie on the test origin', async ({
  page,
  context,
  world,
}) => {
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  const cookie = (await context.cookies()).find((item) => item.name === '__Host-prb_staff');
  expect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Strict', path: '/' });

  await page.goto('/api/health');
  const status = await page.evaluate(() => fetch('/admin/v1/me').then((res) => res.status));
  expect(status).toBe(200);
});

test('harness: the control server moves the clock of M', async ({ request, world, control }) => {
  await control.clock(T0);
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  expect((await request.get('/admin/v1/me')).status()).toBe(200);
  await control.clock(T0 + 900_000);
  expect((await request.get('/admin/v1/me')).status()).toBe(401);
});
