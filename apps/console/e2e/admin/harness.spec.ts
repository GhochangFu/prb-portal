// The checks of the e2e harness of the admin console (R1-24 Task 6): the build output, the cookie
// of the test origin and the clock of the admin group M.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftStaffPage, draftWorld, R } from './draft-world';
import { duplicateWorld } from './duplicate-world';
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

test('TC-R1-26-13 (world) the e2e world makes FQ', async ({ page, world, playwright }) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  await world.seed('SA1');
  await world.logIn(page, 'SA1');

  const open = await page.request.get('/admin/v1/duplicates');
  expect(open.status()).toBe(200);
  const body = (await open.json()) as { items: { id: string }[]; total: number; drives: string[] };
  expect(body.total).toBe(6);
  expect(body.items.map((item) => item.id)).toEqual([q.Q1, q.Q2, q.Q3, q.Q4, q.Q5, q.Q6]);
  expect(body.drives).toEqual(['kpsi26', 'wbpc26']);

  const refused = await page.request.get('/admin/v1/duplicates?status=not_duplicate');
  expect(refused.status()).toBe(200);
  const refusedBody = (await refused.json()) as { items: { id: string }[] };
  expect(refusedBody.items.map((item) => item.id)).toEqual([q.Q8, q.Q9]);
});

test('TC-R1-108-73 (harness) a sent draft is recorded, and reset() removes the new drive', async ({
  browser,
  world,
  control,
}) => {
  test.setTimeout(180_000);
  const code = 'kp_cons_2027';
  const drafts = draftWorld(world);
  // The second round passes only when reset() removed the draft, the version and the database.
  for (const round of [1, 2]) {
    await test.step(`round ${String(round)}`, async () => {
      await drafts.open();
      const page = await draftStaffPage(browser, world, 'SA1');
      const id = await drafts.startDraft(page, R, code);
      const stateNow = async (): Promise<unknown> => {
        const answer = await page.request.get(`/admin/v1/drive-drafts/${id}`);
        expect(answer.status()).toBe(200);
        return ((await answer.json()) as { state: unknown }).state;
      };
      expect(await drafts.recordNow()).toEqual({ kind: 'idle' });

      await drafts.send(page, id, 'Order 12/2026');
      expect(await stateNow()).toBe('sent');
      expect(await drafts.recordNow()).toEqual({
        kind: 'done',
        state: 'refused',
        code: 'drive_not_found',
      });
      expect(await stateNow()).toBe('open');

      await control.createDrive(code);
      await drafts.send(page, id, 'The database is there');
      expect(await drafts.recordNow()).toEqual({ kind: 'done', state: 'recorded', code: null });
      expect(await stateNow()).toBe('recorded');
      // Recorded, but nobody published it. A published drive has its names and dates.
      const drives = await control.publicDrives();
      expect(drives.map((drive) => drive.driveCode)).toEqual([
        'kp_cons_2024',
        'kp_si_2023',
        'wbp_cons_2024',
      ]);
      expect(drives[0]).toMatchObject({
        version: 1,
        names: { en: expect.any(String) as string, bn: expect.any(String) as string },
        opensAt: expect.any(String) as string,
        closesAt: expect.any(String) as string,
      });
      await page.context().close();
      await world.reset();
      expect(await control.publicDrives()).toEqual([]);
    });
  }
});
