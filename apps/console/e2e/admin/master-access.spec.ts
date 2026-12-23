// Who sees the master data (R1-107 Task 8, TC-R1-107-59) and the page before the first load of the
// masters file (TC-R1-107-66).
import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures';
import { masterWorld, staffPage } from './master-world';
import { navLinks } from './pages';

const masters = masterWorld();
test.beforeEach(() => masters.reset());
test.afterEach(() => masters.reset());

const ROW = '/master-data/districts/TD1';
const EXPORT = 'Download the file of the loader (JSON)';
const LISTS = ['States', 'Commissionerates', 'Districts', 'Subdivisions', 'Police stations'];

test('TC-R1-107-59 a super admin changes, a PRB admin reads and exports, a PRB user has no access', async ({
  browser,
  page,
  world,
}) => {
  test.setTimeout(180_000);
  await masters.m0();

  const sa1 = await staffPage(browser, world, 'SA1');
  try {
    await expect(navLinks(sa1).filter({ hasText: 'Master data' })).toHaveCount(1);
    await sa1.goto('/master-data');
    await expect(sa1.getByRole('heading', { level: 1 })).toHaveText('Master data');
    await expect(
      sa1.getByRole('navigation', { name: 'Lists', exact: true }).getByRole('link'),
    ).toHaveText(LISTS);
    await expect(
      sa1.getByText('Export first, then change the file, then load.', { exact: true }),
    ).toBeVisible();
    await sa1.goto('/master-data/districts');
    await expect(sa1.getByRole('link', { name: 'Add a district', exact: true })).toBeVisible();
    await sa1.goto(ROW);
    await expect(sa1.getByRole('heading', { level: 1 })).toHaveText('Paschim Bardhaman (TD1)');
    await expect(sa1.getByRole('button', { name: 'Save the names', exact: true })).toBeVisible();
    await expect(sa1.getByRole('link', { name: 'Make inactive', exact: true })).toBeVisible();
  } finally {
    await sa1.context().close();
  }

  const pa1 = await staffPage(browser, world, 'PA1');
  try {
    await expect(navLinks(pa1).filter({ hasText: 'Master data' })).toHaveCount(1);
    await pa1.goto('/master-data/districts');
    await expect(pa1.getByRole('link', { name: 'Open TD1', exact: true })).toBeVisible();
    await expect(pa1.getByRole('link', { name: /^Add / })).toHaveCount(0);
    await pa1.goto(ROW);
    await expect(pa1.getByRole('heading', { level: 1 })).toHaveText('Paschim Bardhaman (TD1)');
    await expect(pa1.locator('main form')).toHaveCount(0);
    await expect(pa1.getByRole('link', { name: 'Make inactive', exact: true })).toHaveCount(0);
    for (const path of ['/master-data/districts/new', `${ROW}/active`]) {
      expect((await pa1.goto(path))?.status(), path).toBe(403);
    }
    await pa1.goto('/master-data');
    const [download] = await Promise.all([
      pa1.waitForEvent('download'),
      pa1.getByRole('link', { name: EXPORT, exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^masters-\d{8}T\d{6}Z\.json$/);
    const answer = await pa1.request.get('/admin/v1/master-data/export');
    expect(answer.status()).toBe(200);
    expect((await readFile(await download.path())).equals(await answer.body())).toBe(true);
  } finally {
    await pa1.context().close();
  }

  const pu1 = await staffPage(browser, world, 'PU1');
  try {
    await expect(navLinks(pu1).filter({ hasText: 'Helpdesk' })).toHaveCount(1);
    await expect(navLinks(pu1).filter({ hasText: 'Master data' })).toHaveCount(0);
    for (const path of ['/master-data', ROW]) {
      expect((await pu1.goto(path))?.status(), path).toBe(403);
      await expect(pu1.getByRole('heading', { level: 1 })).toHaveText(
        'You do not have access to this page',
      );
      await expect(pu1.locator('body')).not.toContainText('Paschim Bardhaman');
    }
  } finally {
    await pu1.context().close();
  }

  // No login.
  for (const path of ['/master-data', ROW]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in\?/);
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
  }
});

test('TC-R1-107-66 (console) empty tables: the page tells to load the masters file first', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const page = await staffPage(browser, world, 'SA1');
  try {
    await page.goto('/master-data');
    await expect(page.getByText('Load the masters file first.', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: EXPORT, exact: true })).toHaveCount(0);
    await page.goto('/master-data/states');
    await expect(page.getByRole('main').getByRole('status')).toHaveText('0 states');
  } finally {
    await page.context().close();
  }
});
