// The "Export CSV" control of the audit log (R1-28 Task 12, planner decision D14): the file of the
// filter, 1 download for a double activation, the notice of an export above the limit, and no
// control for a PRB admin. Each test starts with audit.reset() and ends with it too.
import { readFile } from 'node:fs/promises';
import type { Download, Page } from '@playwright/test';
import { auditWorld } from './audit-world';
import { field } from './audit-pages';
import { expect, test } from './fixtures';
import { signInInBrowser } from './pages';

const LIST_R4 =
  '/audit-log?from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30';
const M_EXPORT =
  '/admin/v1/audit/export?db=central&from=2026-12-08T06:00:00.000Z&to=2026-12-08T10:00:00.000Z';
const FILE = 'audit-central-20261208T060000Z-20261208T100000Z.csv';
const TOO_LARGE =
  'The export has more than 1,00,000 rows. Make the time range shorter or add a filter.';

test.afterEach(async ({ world }) => {
  await auditWorld(world).reset();
});

// The time to wait after the first download for a second one: a second activation that the guard of
// the control lets through starts its download well within this time.
const SECOND_DOWNLOAD_WAIT_MS = 2_000;

// Waits until React has hydrated the "Export CSV" link: before the hydration a click has no guard.
async function waitForHydration(page: Page): Promise<void> {
  const link = page.getByRole('link', { name: 'Export CSV' });
  await expect(link).toBeVisible();
  await expect
    .poll(() =>
      link.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith('__reactProps')),
      ),
    )
    .toBe(true);
}

async function bytesOf(download: Download): Promise<Buffer> {
  const path = await download.path();
  return readFile(path);
}

// The export of M for the filter R4, with the session of the browser.
async function exportOfM(page: Page): Promise<Buffer> {
  const res = await page.request.get(M_EXPORT);
  expect(res.status()).toBe(200);
  return res.body();
}

test('TC-R1-28-79: Export CSV downloads the file of the filter, and a double activation makes 1 download', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'SA1');
  await page.goto(LIST_R4);
  const listUrl = page.url();
  const exportLink = page.getByRole('link', { name: 'Export CSV' });

  const [first] = await Promise.all([page.waitForEvent('download'), exportLink.click()]);
  expect(first.suggestedFilename()).toBe(FILE);
  const firstBytes = await bytesOf(first);
  expect(firstBytes.equals(await exportOfM(page))).toBe(true);

  for (const run of ['dblclick', 'enter'] as const) {
    // A new page: the guard of the control starts again.
    await page.goto(LIST_R4);
    await waitForHydration(page);
    const downloads: Download[] = [];
    const onDownload = (download: Download): void => {
      downloads.push(download);
    };
    page.on('download', onDownload);
    const before = await audit.exportEvents();
    const firstDownload = page.waitForEvent('download');
    if (run === 'dblclick') {
      await exportLink.dblclick();
    } else {
      await exportLink.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    }
    await firstDownload;
    await page.waitForTimeout(SECOND_DOWNLOAD_WAIT_MS);
    page.off('download', onDownload);
    expect(downloads, run).toHaveLength(1);
    const [only] = downloads;
    if (only === undefined) throw new Error('no download');
    expect(only.suggestedFilename(), run).toBe(FILE);
    expect((await bytesOf(only)).equals(firstBytes), run).toBe(true);
    expect(await audit.exportEvents(), run).toBe(before + 1);
    expect(page.url(), run).toBe(listUrl);
  }
});

test('TC-R1-28-81: an export above the limit shows a notice and no file', async ({
  page,
  world,
}) => {
  test.setTimeout(120_000);
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedBulk('central', {
    firstId: 10001,
    count: 100001,
    from: '2026-12-08T06:00:00.000Z',
    to: '2026-12-08T10:00:00.000Z',
  });
  await signInInBrowser(page, world, 'SA1');
  await page.goto(LIST_R4);
  const downloads: Download[] = [];
  page.on('download', (download) => {
    downloads.push(download);
  });
  await page.getByRole('link', { name: 'Export CSV' }).click();
  const notice = page.locator('main').getByRole('alert').filter({ hasText: TOO_LARGE });
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(5_000);
  expect(downloads).toHaveLength(0);
  expect(
    await page.evaluate(() => {
      const alert = Array.from(document.querySelectorAll('main [role="alert"]')).find((element) =>
        element.textContent.includes('1,00,000'),
      );
      const active = document.activeElement;
      return (
        alert !== undefined && active !== null && (active.contains(alert) || alert.contains(active))
      );
    }),
  ).toBe(true);
  await expect(field(page, 'From (IST)')).toHaveValue('2026-12-08T11:30');
  await expect(field(page, 'To (IST)')).toHaveValue('2026-12-08T15:30');
});

test('R1-28 support: a PRB admin has no Export CSV control', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('PA1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'PA1');
  await page.goto('/audit-log');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Audit log');
  await expect(page.getByRole('link', { name: 'Export CSV' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
});
