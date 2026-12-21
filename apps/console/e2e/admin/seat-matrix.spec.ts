// The read-only seat matrix on the version page of the console (R1-11 Task 6), in Chromium. The
// world is `G1` of the R1-29 test-case file (world.drivesWorld()) with version 2 of kp_si_2023:
// version 1 with the posts and the seat matrix of SM1 (SM2), or (R1-89) of SO1 (SO2).
import type { Browser, Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { signInInBrowser, tableOf, tableTexts } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import type { SeedName, World } from './world';

const CODE = 'kp_si_2023';
const NO_ACCESS = 'You do not have access to this page';
const SI = 'Sub-Inspector (সাব-ইন্সপেক্টর)';
const LSI = 'Lady Sub-Inspector (লেডি সাব-ইন্সপেক্টর)';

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

test('TC-R1-11-43 the version page shows the seat matrix (Review Focus line 4)', async ({
  page,
  browser,
  world,
}) => {
  await world.drivesWorld();
  await world.recordEdited(CODE, 2, 'SM2');
  await signInInBrowser(page, world, 'SA1');

  const answer = await page.goto(`/drives/${CODE}/versions/2`);
  expect(answer?.status()).toBe(200);
  // Wait for the 2 headings before a read of the list of headings.
  const heading = (name: string) =>
    page.locator('main').getByRole('heading', { level: 2, name, exact: true });
  await expect(heading('Test candidates')).toBeVisible();
  await expect(heading('Seat matrix')).toBeVisible();
  const headings = await page.locator('main h2').allInnerTexts();
  const candidates = headings.indexOf('Test candidates');
  expect(candidates).toBeGreaterThanOrEqual(0);
  expect(headings.indexOf('Seat matrix')).toBeGreaterThan(candidates);

  await expect
    .poll(() => tableTexts(tableOf(page, 'Vertical seats')))
    .toEqual({
      head: ['Post', 'Total', 'UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'],
      rows: [
        [SI, '100', '40', '22', '6', '10', '7', '15'],
        [LSI, '20', '8', '4', '1', '2', '2', '3'],
        ['Total', '120', '48', '26', '7', '12', '9', '18'],
      ],
    });
  await expect
    .poll(() => tableTexts(tableOf(page, 'Horizontal seats')))
    .toEqual({
      head: [
        'Post',
        'Ex-servicemen',
        'Civic volunteer',
        'Home guard / NVF',
        'MSP',
        'Sports',
        'Others',
      ],
      rows: [
        [SI, '3', '6', '2', '1', '1', '1'],
        [LSI, '0', '1', '0', '0', '0', '0'],
        ['Total', '3', '7', '2', '1', '1', '1'],
      ],
    });
  await expect
    .poll(() => tableTexts(tableOf(page, 'Seats by gender')))
    .toEqual({
      head: ['Post', 'Male', 'Female', 'Third gender'],
      rows: [
        [LSI, '0', '20', '0'],
        ['Total', '0', '20', '0'],
      ],
    });
  const section = page.locator('section[aria-labelledby="seat-matrix-heading"]');
  await expect(section).toContainText('No gender split: Sub-Inspector');
  await expect(tableOf(page, 'Seats of Sub-Inspector by category').locator('tbody tr')).toHaveCount(
    7,
  );
  await expect(
    page.locator('main').getByText('সাব-ইন্সপেক্টর', { exact: true }).first(),
  ).toHaveAttribute('lang', 'bn');
  await expect(section.locator('input, select, textarea, button, form')).toHaveCount(0);
  await expectNoAxeViolations(page);

  // Version 1 has no seat matrix; the other content of the page stays.
  await page.goto(`/drives/${CODE}/versions/1`);
  await expect(section).toContainText('This version has no seat matrix.');
  await expect(section.locator('table')).toHaveCount(0);
  await expect(tableOf(page, 'Results of the test candidates')).toBeVisible();

  // The compare view lists the 2 new root keys in the section "Other changes".
  await page.goto(`/drives/${CODE}/compare?from=1&to=2`);
  const other = page.locator('main section').filter({
    has: page.getByRole('heading', { level: 2, name: 'Other changes', exact: true }),
  });
  await expect(other).toBeVisible();
  await expect
    .poll(async () =>
      (await other.locator('table tbody tr td:first-child').allInnerTexts()).map((text) =>
        text.trim(),
      ),
    )
    .toEqual(expect.arrayContaining(['posts', 'seatMatrix']));

  // A caller without the permission (design §16).
  await asNewSignIn(browser, world, 'PU1', async (other) => {
    const refused = await other.goto(`/drives/${CODE}/versions/2`);
    expect(refused?.status()).toBe(403);
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    const body = await other.locator('body').innerText();
    expect(body).not.toContain('Seat matrix');
    expect(body).not.toContain('Sub-Inspector');
  });
});

test('TC-R1-89-32 the version page shows the single OBC column (Review Focus line 4)', async ({
  page,
  browser,
  world,
}) => {
  await world.drivesWorld();
  await world.recordEdited(CODE, 2, 'SO2');
  await signInInBrowser(page, world, 'SA1');

  const answer = await page.goto(`/drives/${CODE}/versions/2`);
  expect(answer?.status()).toBe(200);
  // Wait for the 2 headings before a read of the list of headings.
  const heading = (name: string) =>
    page.locator('main').getByRole('heading', { level: 2, name, exact: true });
  await expect(heading('Test candidates')).toBeVisible();
  await expect(heading('Seat matrix')).toBeVisible();
  const headings = await page.locator('main h2').allInnerTexts();
  const candidates = headings.indexOf('Test candidates');
  expect(candidates).toBeGreaterThanOrEqual(0);
  expect(headings.indexOf('Seat matrix')).toBeGreaterThan(candidates);

  await expect
    .poll(() => tableTexts(tableOf(page, 'Vertical seats')))
    .toEqual({
      head: ['Post', 'Total', 'UR', 'SC', 'ST', 'OBC', 'EWS'],
      rows: [
        [SI, '100', '40', '22', '6', '17', '15'],
        [LSI, '20', '8', '4', '1', '4', '3'],
        ['Total', '120', '48', '26', '7', '21', '18'],
      ],
    });
  await expect
    .poll(() => tableTexts(tableOf(page, 'Horizontal seats')))
    .toEqual({
      head: [
        'Post',
        'Ex-servicemen',
        'Civic volunteer',
        'Home guard / NVF',
        'MSP',
        'Sports',
        'Others',
      ],
      rows: [
        [SI, '3', '6', '2', '1', '1', '1'],
        [LSI, '0', '1', '0', '0', '0', '0'],
        ['Total', '3', '7', '2', '1', '1', '1'],
      ],
    });
  await expect
    .poll(() => tableTexts(tableOf(page, 'Seats by gender')))
    .toEqual({
      head: ['Post', 'Male', 'Female', 'Third gender'],
      rows: [
        [LSI, '0', '20', '0'],
        ['Total', '0', '20', '0'],
      ],
    });
  const byCategory = tableOf(page, 'Seats of Sub-Inspector by category').locator('tbody tr');
  await expect(byCategory).toHaveCount(6);
  await expect
    .poll(async () => (await byCategory.nth(3).locator('th, td').allInnerTexts()).slice(0, 2))
    .toEqual(['OBC', '17']);
  const section = page.locator('section[aria-labelledby="seat-matrix-heading"]');
  await expect(section).not.toContainText('OBC-A');
  await expect(section).not.toContainText('OBC-B');
  await expect(
    page.locator('main').getByText('সাব-ইন্সপেক্টর', { exact: true }).first(),
  ).toHaveAttribute('lang', 'bn');
  await expect(section.locator('input, select, textarea, button, form')).toHaveCount(0);
  await expectNoAxeViolations(page);

  // A caller without the permission (design §16).
  await asNewSignIn(browser, world, 'PU1', async (other) => {
    const refused = await other.goto(`/drives/${CODE}/versions/2`);
    expect(refused?.status()).toBe(403);
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    const body = await other.locator('body').innerText();
    expect(body).not.toContain('Seat matrix');
    expect(body).not.toContain('OBC');
    expect(body).not.toContain('Sub-Inspector');
  });
});
