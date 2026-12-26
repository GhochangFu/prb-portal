// The read pages of the drive configuration in the console (R1-29 Task 15): the drive list, the
// version list of a drive, the compare view and the not-found pages, in Chromium. The world is
// `G1` of the test-case file (world.drivesWorld()).
import type { Browser, Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { navLinks, signInInBrowser, tableOf, tableTexts } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import type { SeedName, World } from './world';

const CODE = 'kp_cons_2024';
const NAME_EN = 'KP Constable / Lady Constable 2024';
const NAME_BN = 'কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪';
const NO_ACCESS = 'You do not have access to this page';
const SECTIONS = [
  'Dates and edit window',
  'Eligibility rules',
  'Form fields',
  'Fees',
  'Other changes',
] as const;

// A page in a new browser context, signed in as the account; the context closes after fn.
async function asNewSignIn(
  browser: Browser,
  world: World,
  name: SeedName,
  fn: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    const page = await context.newPage();
    await signInInBrowser(page, world, name);
    await fn(page);
  } finally {
    await context.close();
  }
}

// The cells of the row of the table whose first cell is the text.
function rowOf(rows: string[][], first: string): string[] | undefined {
  return rows.find((row) => row[0] === first);
}

test('TC-R1-29-72 the drive list is shown by permission', async ({ browser, world }) => {
  await world.drivesWorld();
  for (const name of ['SA1', 'PA1'] as const) {
    await asNewSignIn(browser, world, name, async (page) => {
      const links = navLinks(page);
      // R1-108: only SA1 has the page of the seat matrix.
      const seats = name === 'SA1' ? ['Seat matrix'] : [];
      // R1-25: SA1 also has the helpdesk search (PA1 has no helpdesk.search).
      const helpdesk = name === 'SA1' ? ['Helpdesk search'] : [];
      // R1-105: both have the contact changes; only SA1 has the list of the requests.
      const review = name === 'SA1' ? ['Contact change requests'] : [];
      // R1-114: both have the messages.
      // R1-106: only SA1 has the staff accounts.
      const staff = name === 'SA1' ? ['Staff accounts'] : [];
      await expect(links).toHaveCount(
        8 + seats.length + helpdesk.length + review.length + staff.length,
      );
      await expect(links).toHaveText([
        'Dashboard',
        'Drive configuration',
        ...seats,
        ...helpdesk,
        'Duplicate check',
        'Held applications',
        'Contact changes',
        ...review,
        'Messages',
        'Master data',
        ...staff,
        'Audit log',
      ]);

      const answer = await page.goto('/drives');
      expect(answer?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Drive configuration');
      const { head, rows } = await tableTexts(tableOf(page, 'Drives'));
      expect(head).toEqual(['Drive', 'Name', 'Published version', 'Version in progress']);
      for (const code of ['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024']) {
        expect(rowOf(rows, code)?.[2], code).toBe('1');
      }
      expect(rowOf(rows, 'wbp_si_2024')?.[2]).toBe('Not published');
      expect(rowOf(rows, CODE)?.[1]).toContain(NAME_EN);
      await expectNoAxeViolations(page);
    });
  }

  await asNewSignIn(browser, world, 'PU1', async (page) => {
    await expect(navLinks(page).filter({ hasText: 'Drive configuration' })).toHaveCount(0);
    const answer = await page.goto('/drives');
    expect(answer?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    expect(await page.locator('body').innerText()).not.toContain(CODE);
    await expectNoAxeViolations(page);
  });
});

test('TC-R1-29-73 the version list of a drive (Review Focus line 4)', async ({ page, world }) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  await signInInBrowser(page, world, 'SA2');

  const answer = await page.goto(`/drives/${CODE}`);
  expect(answer?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NAME_EN);
  const bengali = page.locator('main').getByText(NAME_BN, { exact: true });
  await expect(bengali).toHaveAttribute('lang', 'bn');

  const table = tableOf(page, 'Versions');
  await expect(table.locator('caption')).toHaveCount(1);
  const { head, rows } = await tableTexts(table);
  expect(head).toEqual([
    'Version',
    'State',
    'Prepared by',
    'Approved or refused by',
    'Publish requested',
    'Went live',
  ]);
  expect(rows.map((row) => row.slice(0, 3))).toEqual([
    ['View version 3', 'Recorded', 'None'],
    ['View version 2', 'Prepared', 'RINA DAS'],
    ['View version 1', 'Published', 'RINA DAS'],
  ]);
  expect(rows[2]?.[3]).toBe('TAPAS GHOSH');
  for (const version of [3, 2, 1]) {
    await expect(
      table.getByRole('link', { name: `View version ${String(version)}`, exact: true }),
    ).toHaveAttribute('href', `/drives/${CODE}/versions/${String(version)}`);
  }
  await expectNoAxeViolations(page);

  // The version page: the result of each test candidate with the fields shown and the documents
  // required (design §8.4 point 2), as lists, not counts.
  await page.goto(`/drives/${CODE}/versions/2`);
  const candidates = tableOf(page, 'Results of the test candidates');
  await expect(candidates.locator('caption')).toHaveCount(1);
  const result = await tableTexts(candidates);
  expect(result.head).toEqual(['Candidate', 'Result', 'Fee', 'Fields shown', 'Documents required']);
  expect(result.rows[0]?.slice(0, 2)).toEqual(['c32-61-01-a-minus', 'Not eligible']);
  expect(result.rows[0]?.[4]).toBe('None');
  // The fields show their labels in English and Bengali (owner answer Q8), not their IDs.
  const fields = candidates.locator('tbody tr').first().locator('td').nth(3).locator('ul > li');
  expect(await fields.allInnerTexts()).toContain('Date of birth (জন্ম তারিখ)');
  await expect(fields.first().locator('span[lang="bn"]')).toHaveText('জন্ম তারিখ');
  // The first 20 test candidates are in the table, the others in a details element.
  await expect(candidates.locator('tbody tr')).toHaveCount(20);
  await expectNoAxeViolations(page);
});

test('TC-R1-29-95 the long list of test candidates folds, also with JavaScript off', async ({
  browser,
  world,
}) => {
  await world.drivesWorld();
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    await world.logIn(page, 'SA2');
    await page.goto(`/drives/${CODE}/versions/1`);
    const total = Number(
      /The ([0-9,]+) test candidates pass/
        .exec(await page.locator('main').innerText())?.[1]
        ?.replace(/,/g, ''),
    );
    expect(total).toBeGreaterThan(20);
    const first = tableOf(page, 'Results of the test candidates');
    await expect(first.locator('tbody tr')).toHaveCount(20);
    const details = page.locator('main details');
    await expect(details).toHaveCount(1);
    const summary = details.locator('summary');
    await expect(summary).toHaveText(`Show the other ${String(total - 20)} test candidates`);
    const rest = tableOf(page, `Test candidates 21 to ${String(total)}`);
    await expect(rest).toBeHidden();
    // The native details element opens with no script.
    await summary.click();
    await expect(rest).toBeVisible();
    await expect(rest.locator('tbody tr')).toHaveCount(total - 20);
  } finally {
    await context.close();
  }
});

test('TC-R1-29-78 the compare view (Review Focus line 4)', async ({ page, world }) => {
  await world.drivesWorld();
  await world.recordEdited(CODE, 4, 'K2F');
  await signInInBrowser(page, world, 'PA1');

  await page.goto(`/drives/${CODE}`);
  await page.getByLabel('From version').selectOption('1');
  await page.getByLabel('To version').selectOption('4');
  await page.getByRole('button', { name: 'Compare' }).click();
  await expect(page).toHaveURL(`${E2E_ORIGIN}/drives/${CODE}/compare?from=1&to=4`);

  const h2 = page.locator('main h2');
  for (const heading of SECTIONS) await expect(h2.filter({ hasText: heading })).toHaveCount(1);
  const section = (heading: string) =>
    page.locator('main section').filter({
      has: page.getByRole('heading', { level: 2, name: heading, exact: true }),
    });
  for (const heading of SECTIONS) {
    const tables = section(heading).locator('table');
    if ((await tables.count()) === 0) {
      await expect(section(heading)).toContainText('No change');
      continue;
    }
    expect((await tableTexts(tables)).head, heading).toEqual(['Item', 'Change', 'Before', 'After']);
  }
  // K2F against version 1: no eligibility change and no other change.
  await expect(section('Eligibility rules').locator('table')).toHaveCount(0);
  await expect(section('Other changes').locator('table')).toHaveCount(0);

  const form = section('Form fields');
  await expect(form.locator('table')).toContainText('field category');
  for (const text of ['শ্রেণি', 'সামাজিক শ্রেণি']) {
    await expect(form.getByText(text, { exact: true })).toHaveAttribute('lang', 'bn');
  }
  const fees = section('Fees');
  for (const text of ['₹23', '₹25']) {
    expect(await fees.getByRole('cell', { name: text, exact: true }).count(), text).toBeGreaterThan(
      0,
    );
  }

  const body = await page.locator('body').innerText();
  expect(body).not.toContain('{"');
  expect(body).not.toContain('":');
  for (const table of await page.locator('main section table').all()) {
    for (const row of (await tableTexts(table)).rows) {
      expect(row[0], row.join(' | ')).not.toContain('[');
    }
  }
  await expectNoAxeViolations(page);
});

test('TC-R1-29-80 not-found pages', async ({ page, world }) => {
  await world.drivesWorld();
  await signInInBrowser(page, world, 'SA1');
  const heading = page.getByRole('heading', { level: 1 });

  const drive = await page.goto('/drives/zz99');
  expect(drive?.status()).toBe(404);
  await expect(heading).toHaveText('Drive not found');
  await expect(page).toHaveTitle('Drive not found – WBPRB Admin Console');
  await expectNoAxeViolations(page);

  for (const version of ['7', 'abc']) {
    const answer = await page.goto(`/drives/${CODE}/versions/${version}`);
    expect(answer?.status(), version).toBe(404);
    await expect(heading).toHaveText('Version not found');
    await expect(page).toHaveTitle('Version not found – WBPRB Admin Console');
    await expectNoAxeViolations(page);
  }

  const same = await page.goto(`/drives/${CODE}/compare?from=2&to=2`);
  expect(same?.status()).toBe(200);
  const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
  await expect(summary).toContainText('Select 2 different versions');
  await expect(page.getByLabel('From version')).toBeVisible();
  await expect(page.getByLabel('To version')).toBeVisible();
  await expect(page.locator('main table')).toHaveCount(0);
  await expectNoAxeViolations(page);

  const recheck = await page.goto(`/drives/${CODE}/versions/1/recheck`);
  expect(recheck?.status()).toBe(404);
  await expect(heading).toHaveText('Re-check not found');
  await expect(page).toHaveTitle('Re-check not found – WBPRB Admin Console');
  await expectNoAxeViolations(page);
});
