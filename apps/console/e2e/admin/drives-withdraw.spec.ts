// The withdraw of an approved version in the console (R1-56 Task 12): the withdraw with a reason
// in the browser, the form and the action only for config.publish (and CSRF), and the withdraw with
// no JavaScript with a repeated submit of an old page. The world is `G1` of the test-case file
// (world.drivesWorld()); version 2 is approved with the store steps of the control server, and the
// withdraw is always done through the console.
import type { Browser, Locator, Page } from '@playwright/test';
import { formTokenOf } from '../../lib/form-token.server';
import { AXE_TEST_TIMEOUT, expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { tableOf, tableTexts } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import { STAFF_COOKIE, type SeedName, type World } from './world';

const CODE = 'kp_cons_2024';
const PAGE = `/drives/${CODE}/versions/2`;
const ACT = `${PAGE}/act`;
const WITHDRAW_PATH = `/admin/v1/drives/${CODE}/versions/2/withdraw`;
const WITHDRAWN = 'drive_config.withdrawn';
const WITHDRAW = 'Withdraw this version';
const FIELD = 'Reason for the withdrawal';
const REQUIRED = 'Enter the reason for the withdrawal';
const DONE = 'The version is withdrawn.';
const CHANGED =
  'This version changed while you looked at it. The page now shows its current state.';
const NO_ACCESS = 'You do not have access to this page';
const R1 = 'The advertisement is cancelled by order 7/2026';
const BN_REASON = 'ভুল বিজ্ঞাপন নম্বর';
const EVIL = 'https://evil.example.test';

test.describe.configure({ timeout: 3 * AXE_TEST_TIMEOUT });

// Version 2 approved: SA1 prepares, SA2 approves.
async function approved(world: World): Promise<void> {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  await world.driveApprove(CODE, 2, 'SA2');
}

// A new page in a new browser context with the account signed in (the 2 POST calls of R1-07).
async function signedIn(
  browser: Browser,
  world: World,
  name: SeedName,
  javaScriptEnabled = true,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    javaScriptEnabled,
  });
  const page = await context.newPage();
  await world.logIn(page, name);
  return page;
}

// The value of the row of the version details with the label.
function detail(page: Page, label: string): Locator {
  return page
    .locator('main dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');
}

function withdrawButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: WITHDRAW, exact: true });
}

async function sessionCookie(page: Page): Promise<string> {
  const value = (await page.context().cookies()).find((c) => c.name === STAFF_COOKIE)?.value;
  if (value === undefined) throw new Error('no session cookie');
  return value;
}

// The requests to M of the running test for the withdraw of version 2.
async function withdrawRequests(
  world: World,
): Promise<{ method: string; status: number | undefined }[]> {
  return (await world.mRequests())
    .filter((req) => req.path === WITHDRAW_PATH)
    .map((req) => ({ method: req.method, status: req.status }));
}

test('TC-R1-56-17 withdraw with a reason in the browser', async ({ browser, world }) => {
  await approved(world);
  const before = await world.auditCount(WITHDRAWN);
  const page = await signedIn(browser, world, 'SA3');
  await page.goto(PAGE);
  await expectNoAxeViolations(page);

  // An empty reason. The form has noValidate, so the attribute `required` does not stop the
  // submit: with JavaScript the form shows its error; before the hydration the plain form POST
  // gets the same error from the act route. Click again until the error shows (TC-R1-58-43).
  const field = page.getByRole('textbox', { name: FIELD, exact: true });
  const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
  await expect(async () => {
    if (!(await summary.isVisible())) await withdrawButton(page).click({ timeout: 1000 });
    await expect(summary).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  const link = summary.getByRole('link', { name: REQUIRED, exact: true });
  const id = await field.getAttribute('id');
  await expect(link).toHaveAttribute('href', `#${String(id)}`);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  const describedBy = (await field.getAttribute('aria-describedby')) ?? '';
  const describedIds = describedBy.split(' ').filter((one) => one !== '');
  const describedTexts = await Promise.all(
    describedIds.map((one) => page.locator(`[id="${one}"]`).innerText()),
  );
  expect(describedTexts.some((text) => text.includes(REQUIRED))).toBe(true);
  await expect(page).toHaveTitle(/^Error: /);
  await expect(detail(page, 'State')).toHaveText('Approved');
  expect((await world.publishRow(CODE, 2))?.state).toBe('approved');
  await expectNoAxeViolations(page);

  await field.fill(R1);
  await expect(async () => {
    if (new URL(page.url()).searchParams.get('notice') !== 'withdrawn') {
      await withdrawButton(page).click({ timeout: 1000 });
    }
    await expect(page).toHaveURL(`${E2E_ORIGIN}${PAGE}?notice=withdrawn`, { timeout: 5000 });
  }).toPass({ timeout: 30_000 });
  const status = page.getByRole('status').filter({ hasText: DONE });
  await expect(status).toHaveCount(1);
  await expect(status).toBeFocused();
  await expect(detail(page, 'State')).toHaveText('Withdrawn');
  await expect(detail(page, 'Withdrawn by')).toHaveText('সৌরভ পাল');
  await expect(detail(page, 'Withdrawn at')).toHaveText(/IST$/);
  await expect(detail(page, FIELD)).toHaveText(R1);
  await expect(
    page.locator('form').filter({ has: page.locator('input[value="withdraw"]') }),
  ).toHaveCount(0);
  await expect(withdrawButton(page)).toHaveCount(0);
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Publish', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Publish', exact: true }),
  ).toHaveCount(0);
  await expectNoAxeViolations(page);

  await page.goto(`/drives/${CODE}`);
  const versions = await tableTexts(tableOf(page, 'Versions'));
  const states = Object.fromEntries(versions.rows.map((row) => [row[0] ?? '', row[1] ?? '']));
  expect(states['View version 2']).toBe('Withdrawn');
  expect(states['View version 1']).toBe('Published');
  await expectNoAxeViolations(page);

  await page.goto('/drives');
  const drives = await tableTexts(tableOf(page, 'Drives'));
  const column = drives.head.indexOf('Version in progress');
  expect(column).toBeGreaterThan(0);
  expect(drives.rows.find((row) => row[0] === CODE)?.[column]).toBe('None');
  await expectNoAxeViolations(page);

  expect(await world.auditCount(WITHDRAWN)).toBe(before + 1);
  await page.context().close();
});

test('TC-R1-56-18 the form and the action only for config.publish; CSRF', async ({
  browser,
  world,
}) => {
  await approved(world);
  const before = await world.auditCount(WITHDRAWN);
  const pa1 = await signedIn(browser, world, 'PA1');
  const sa3 = await signedIn(browser, world, 'SA3');
  const unchanged = async (): Promise<void> => {
    expect((await world.publishRow(CODE, 2))?.state).toBe('approved');
    expect(await world.auditCount(WITHDRAWN)).toBe(before);
  };

  // (a) The version page of PA1 has no withdraw form.
  const view = await pa1.request.get(PAGE);
  expect(view.status()).toBe(200);
  const html = await view.text();
  expect(html).not.toContain(WITHDRAW);
  expect(html).not.toMatch(/name="action"[^>]*value="withdraw"|value="withdraw"[^>]*name="action"/);

  // (b) PA1 posts with a valid withdraw token of its own session: M refuses it.
  const pa1Token = formTokenOf(await sessionCookie(pa1), CODE, '2', 'withdraw');
  const own = await pa1.request.post(ACT, {
    headers: { origin: E2E_ORIGIN },
    form: { action: 'withdraw', token: pa1Token, reason: R1 },
    maxRedirects: 0,
  });
  expect(own.status()).toBe(403);
  expect(await own.text()).toContain(NO_ACCESS);
  await expect.poll(() => withdrawRequests(world)).toEqual([{ method: 'POST', status: 403 }]);
  await unchanged();

  // (c) SA3 posts with the token of the session of PA1: the console refuses it.
  const foreign = await sa3.request.post(ACT, {
    headers: { origin: E2E_ORIGIN },
    form: { action: 'withdraw', token: pa1Token, reason: R1 },
    maxRedirects: 0,
  });
  expect(foreign.status()).toBe(403);
  expect(await foreign.text()).toContain(NO_ACCESS);
  expect(await withdrawRequests(world)).toHaveLength(1);
  await unchanged();

  // (d) A page of another site posts with the cookies of SA3 and no token.
  const forged = await sa3.request.post(ACT, {
    headers: { origin: EVIL },
    form: { action: 'withdraw', reason: R1 },
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(403);
  expect(await forged.text()).toContain(NO_ACCESS);
  expect(await withdrawRequests(world)).toHaveLength(1);
  await unchanged();

  await pa1.context().close();
  await sa3.context().close();
});

test.describe('with no JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('TC-R1-56-19 withdraw with no JavaScript; a repeated submit (Review Focus line 4)', async ({
    browser,
    world,
  }) => {
    await approved(world);
    const before = await world.auditCount(WITHDRAWN);
    const page = await signedIn(browser, world, 'SA1', false);
    await page.goto(PAGE);
    // The old page: the same version page in a second tab of the same browser, opened before the
    // withdraw. The back button does not give it again: each console page has Cache-Control
    // no-store, so the browser loads the page again with the state withdrawn (tried in Task 12).
    const old = await page.context().newPage();
    await old.goto(PAGE);
    await old.getByRole('textbox', { name: FIELD, exact: true }).fill(BN_REASON);

    await page.getByRole('textbox', { name: FIELD, exact: true }).fill(BN_REASON);
    await withdrawButton(page).click();
    await page.waitForURL((url) => url.searchParams.get('notice') === 'withdrawn');
    await expect(detail(page, 'State')).toHaveText('Withdrawn');
    const status = page.getByRole('status').filter({ hasText: DONE });
    await expect(status).toHaveCount(1);
    await expect(status).toBeFocused();
    const reason = detail(page, FIELD).locator('[lang="bn"]');
    await expect(reason).toHaveText(BN_REASON);
    expect(await reason.textContent()).toBe(BN_REASON);

    // The form of the old page again.
    await withdrawButton(old).click();
    await old.waitForURL((url) => url.searchParams.get('notice') === 'changed');
    await expect(old.getByRole('status').filter({ hasText: CHANGED })).toHaveCount(1);
    await expect(detail(old, 'State')).toHaveText('Withdrawn');
    expect(await world.auditCount(WITHDRAWN)).toBe(before + 1);
    expect((await world.publishRow(CODE, 2))?.withdrawal_reason).toBe(BN_REASON);
    const shown = old.url();
    await page.context().close();

    // axe runs in the page, so only with JavaScript (as the no-JavaScript tests of R1-29): the
    // same page in a context with JavaScript, signed in as SA2 (a second sign-in of SA1 in the same
    // time step would use the same code again, which M refuses).
    const checked = await signedIn(browser, world, 'SA2', true);
    await checked.goto(shown);
    await expect(detail(checked, 'State')).toHaveText('Withdrawn');
    await expectNoAxeViolations(checked);
    await checked.context().close();
  });
});
