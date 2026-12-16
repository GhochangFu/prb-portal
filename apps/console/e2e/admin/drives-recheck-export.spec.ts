// The download of a full re-check list in the console (R1-55 Task 12): the console decides no
// permission, the download of 2500 entries in the browser, and a list of 2 entries with the
// keyboard. The world is `G1` of the test-case file (world.drivesWorld()); each test makes its
// state with the store steps of the control server.
import { readFile } from 'node:fs/promises';
import type { Browser, Download, Locator, Page } from '@playwright/test';
import { AXE_TEST_TIMEOUT, expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { signInInBrowser } from './pages';
import { BASE_HIGHEST, E2E_ORIGIN, UA } from './ports';
import type { SeedName, World } from './world';

const CODE = 'kp_cons_2024';
const EXPORT = `/drives/${CODE}/versions/2/recheck/export?list=fee_changes`;
const EXPORTED = 'drive_config.recheck_exported';
const NO_ACCESS = 'You do not have access to this page';
const BOM = '﻿';
const FEE_HEADER =
  'application_id,status,channel,old_fee_paise,old_fee_code,new_fee_paise,new_fee_code,difference_paise\r\n';
const NOT_ELIGIBLE_HEADER = 'application_id,status,age_result,failed_rules\r\n';
// The 4 lines of TC-R1-55-02 (the fee list of G3).
const G3_FEE_LINES = [
  'A-0001,submitted,online,17000,,18000,,1000\r\n',
  'A-0003,submitted,online,17000,,18000,,1000\r\n',
  'A-0004,draft,online,17000,,18000,,1000\r\n',
  'A-0005,submitted,esahaj,19300,,20300,,1000\r\n',
];
const FEE_LINK = 'Download the full list of fee differences (CSV)';
const NOT_ELIGIBLE_LINK = 'Download the full list of applications that are not eligible now (CSV)';
const CUT = 'The first 1000 are shown.';

test.describe.configure({ timeout: 2 * AXE_TEST_TIMEOUT });

// `G3`: version 2 prepared by SA1, approved by SA2 and published by SA1 (a corrigendum).
async function g3(world: World, version = 2): Promise<void> {
  await world.drivePrepare(CODE, version, 'SA1');
  await world.driveApprove(CODE, version, 'SA2');
  await world.drivePublish(CODE, version, 'SA1');
}

// A new browser context with the account signed in through the console (the 2 POST calls of
// R1-07): its request context keeps the cookies.
async function signedIn(browser: Browser, world: World, name: SeedName): Promise<Page> {
  const context = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const page = await context.newPage();
  await world.logIn(page, name);
  return page;
}

// The requests to M of the running test for the download of a re-check list.
async function exportRequests(world: World): Promise<string[]> {
  return (await world.mRequests())
    .filter((req) => req.path.includes('/recheck/export'))
    .map((req) => `${req.method} ${req.path}`);
}

// The section of the re-check page with the level 2 heading.
function section(page: Page, heading: string): Locator {
  return page.locator('main section').filter({
    has: page.getByRole('heading', { level: 2, name: heading, exact: true }),
  });
}

// Selects the link (or presses the key) until the download starts: after a page load a click can
// come before the hydration (TC-R1-58-43).
async function downloadOf(page: Page, start: () => Promise<void>): Promise<Download> {
  let download: Download | undefined;
  await expect(async () => {
    const wait = page.waitForEvent('download', { timeout: 5000 });
    await start();
    download = await wait;
  }).toPass({ timeout: 30_000 });
  if (download === undefined) throw new Error('no download');
  return download;
}

// The bytes of the saved file of the download.
async function savedBytes(download: Download): Promise<Buffer> {
  return readFile(await download.path());
}

// The outline width in px of the focused element (0 when its outline style is none).
function focusOutline(page: Page): Promise<number> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null) return 0;
    const style = getComputedStyle(element);
    return style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth);
  });
}

test('TC-R1-55-17 the console decides no permission for the download', async ({
  browser,
  world,
}) => {
  await world.drivesWorld();
  await g3(world);
  const before = await world.auditCount(EXPORTED);

  // (a) PU1 has no config.read: proxy.ts gives the 403 page before the route runs (edit E4).
  const pu1 = await signedIn(browser, world, 'PU1');
  const denied = await pu1.request.get(EXPORT, { maxRedirects: 0 });
  expect(denied.status()).toBe(403);
  const deniedBody = await denied.text();
  expect(deniedBody).toContain(NO_ACCESS);
  expect(deniedBody).not.toContain('application_id');
  expect(deniedBody).not.toContain('A-000');
  expect(await exportRequests(world)).toEqual([]);
  expect(await world.auditCount(EXPORTED)).toBe(before);
  await pu1.context().close();

  // (b) No cookie: 303 to the sign-in page; M gets no export request.
  const anonymous = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const signedOut = await anonymous.request.get(EXPORT, { maxRedirects: 0 });
  expect(signedOut.status()).toBe(303);
  const location = signedOut.headers().location ?? '';
  expect(new URL(location, E2E_ORIGIN).pathname + new URL(location, E2E_ORIGIN).search).toMatch(
    /^\/sign-in\?returnTo=/,
  );
  expect(await exportRequests(world)).toEqual([]);
  await anonymous.close();

  // (c) PA1 has config.read: the file of TC-R1-55-02, and exactly 1 audit event of PA1.
  const pa1 = await signedIn(browser, world, 'PA1');
  const file = await pa1.request.get(EXPORT, { maxRedirects: 0 });
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toBe('text/csv; charset=utf-8');
  expect(
    (await file.body()).equals(Buffer.from(`${BOM}${FEE_HEADER}${G3_FEE_LINES.join('')}`, 'utf8')),
  ).toBe(true);
  expect(await world.auditCount(EXPORTED)).toBe(before + 1);
  const events = await world.auditEvents(EXPORTED);
  expect(events.at(-1)?.actor_id).toBe(world.seeded('PA1').id);
  await pa1.context().close();
});

test('TC-R1-55-18 the download of 2500 entries in the browser', async ({
  page,
  world,
  control,
}) => {
  await world.drivesWorld();
  // `GX`: the fake port gives 2500 copies of A-0001 for kp_cons_2024, then the steps of `G3`.
  await control.send({ op: 'app-copies', driveCode: CODE, count: 2500 });
  await g3(world);
  await signInInBrowser(page, world, 'PA1');
  await page.goto(`/drives/${CODE}/versions/2/recheck`);

  // The count has the number format of the console (formatNumber: 2,500).
  const fees = section(page, 'Fee differences (2,500)');
  await expect(fees).toBeVisible();
  await expect(fees.getByText(CUT, { exact: true })).toBeVisible();
  const link = fees.getByRole('link', { name: FEE_LINK, exact: true });
  await expect(link).toBeVisible();
  const notEligible = section(page, 'Applications that are not eligible now (0)');
  await expect(notEligible.getByText('None', { exact: true })).toBeVisible();
  await expect(notEligible.getByRole('link')).toHaveCount(0);
  await expectNoAxeViolations(page);

  const download = await downloadOf(page, () => link.click());
  expect(download.suggestedFilename()).toBe(`recheck-${CODE}-v2-fee-changes.csv`);
  const bytes = await savedBytes(download);
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const lines = bytes.subarray(3).toString('utf8').split('\r\n');
  expect(`${lines[0] ?? ''}\r\n`).toBe(FEE_HEADER);
  // The last line ends with CRLF: the split gives an empty text after it.
  expect(lines.at(-1)).toBe('');
  expect(lines.slice(1, -1)).toHaveLength(2500);
  await expect(page).toHaveURL(/\/drives\/kp_cons_2024\/versions\/2\/recheck$/);
});

test('TC-R1-55-19 a list of 2 entries; the link with the keyboard', async ({
  page,
  world,
  control,
}) => {
  await world.drivesWorld();
  // `GA` at the next free version n (edit E7): the K2A content, then prepare, approve, publish.
  const version = BASE_HIGHEST + 1;
  await control.recordEdited(CODE, version, 'K2A');
  await g3(world, version);
  await signInInBrowser(page, world, 'SA1');
  await page.goto(`/drives/${CODE}/versions/${String(version)}/recheck`);

  const link = page.getByRole('link', { name: NOT_ELIGIBLE_LINK, exact: true });
  await expect(link).toBeVisible();
  let focused = false;
  for (let press = 0; press < 60 && !focused; press += 1) {
    await page.keyboard.press('Tab');
    focused = await link.evaluate((element) => element === document.activeElement);
  }
  await expect(link).toBeFocused();
  expect(await focusOutline(page)).toBeGreaterThanOrEqual(2);
  await expect(page.getByText(CUT, { exact: true })).toHaveCount(0);
  await expect(section(page, 'Fee differences (0)').getByRole('link')).toHaveCount(0);

  const download = await downloadOf(page, () => page.keyboard.press('Enter'));
  expect(download.suggestedFilename()).toBe(`recheck-${CODE}-v${String(version)}-not-eligible.csv`);
  expect((await savedBytes(download)).toString('utf8')).toBe(
    `${BOM}${NOT_ELIGIBLE_HEADER}A-0003,submitted,over_age,age\r\nA-0005,submitted,over_age,age\r\n`,
  );
  await expectNoAxeViolations(page);
});
