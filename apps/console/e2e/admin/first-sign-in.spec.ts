// The first sign-in of the console (R1-24 Task 9): the TOTP enrolment on /sign-in/set-up, the
// recovery codes, and the forced password change on /account/password.
import { testPassword } from '@prb/testing';
import { totpCode, totpStepOf } from '@prb/staff';
import type { Page } from '@playwright/test';
import { control } from './control';
import { expect, test } from './fixtures';
import { stepOneInBrowser } from './pages';
import { E2E_ORIGIN } from './ports';
import { PENDING_COOKIE, STAFF_COOKIE, type World } from './world';

const WRONG_CODE = 'The code is not correct. Enter the 6-digit code from your authenticator app.';
const SECRET_GROUPS = /^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/;
const RECOVERY_CODE = /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/;
const QR_ALT = 'QR code for your authenticator app';
const ENROL = '/admin/v1/session/enrol';
const PASSWORD = '/admin/v1/me/password';

// The secret that the set-up page shows, without the spaces.
async function shownSecret(page: Page): Promise<string> {
  const text = ((await page.locator('#totp-secret').textContent()) ?? '').trim();
  expect(text).toMatch(SECRET_GROUPS);
  return text.replaceAll(' ', '');
}

// code(K, step of the clock of M) for the secret that the page shows.
async function currentCode(secret: string): Promise<string> {
  return totpCode(secret, totpStepOf(await control.now()));
}

// Step 1 of PA2 with F2, then the enrolment up to the recovery codes. Gives the secret and the 10
// codes.
async function enrol(page: Page, world: World): Promise<{ secret: string; codes: string[] }> {
  await stepOneInBrowser(page, world, 'PA2');
  await expect(page).toHaveURL(/\/sign-in\/set-up(\?|$)/);
  const secret = await shownSecret(page);
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(await currentCode(secret));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/sign-in\/recovery-codes$/);
  const codes = (await page.locator('#recovery-codes li').allTextContents()).map((c) => c.trim());
  expect(codes).toHaveLength(10);
  for (const code of codes) expect(code).toMatch(RECOVERY_CODE);
  return { secret, codes };
}

async function changePassword(
  page: Page,
  current: string,
  next: string,
  repeat = next,
): Promise<void> {
  await page.getByLabel('Current password').fill(current);
  await page.getByRole('textbox', { name: 'New password', exact: true }).fill(next);
  await page.getByLabel('Repeat the new password').fill(repeat);
  await page.getByRole('button', { name: 'Change password' }).click();
}

// The requests of the page with the method and the path.
function requestsOf(page: Page, method: string, path: string): string[] {
  const found: string[] = [];
  page.on('request', (req) => {
    if (req.method() === method && new URL(req.url()).pathname === path) found.push(req.url());
  });
  return found;
}

// A password of exactly n characters with no personal data.
function passwordOf(n: number): string {
  const text = testPassword('n2').replaceAll('-', 'x');
  return (text + text).slice(0, n);
}

test('TC-R1-24-16 PA2 sets up the app, saves the codes and changes the password', async ({
  page,
  context,
  world,
}) => {
  await world.seedST();
  const pa2 = await world.seed('PA2');
  await enrol(page, world);
  await expect(page.getByRole('img', { name: QR_ALT })).toHaveCount(0); // the codes view only
  await page.getByRole('button', { name: 'I have saved the codes' }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  await changePassword(page, pa2.password, passwordOf(20));
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  const session = (await context.cookies()).find((cookie) => cookie.name === STAFF_COOKIE);
  expect(session).toBeDefined();
});

test('TC-R1-24-17 the secret and the codes stay in the page of the console origin', async ({
  page,
  world,
}) => {
  await world.seedST();
  const pa2 = await world.seed('PA2');
  const urls: string[] = [];
  page.on('request', (req) => urls.push(req.url()));
  const visited: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) visited.push(frame.url());
  });
  let setUpCache: string | undefined;
  page.on('response', (res) => {
    if (new URL(res.url()).pathname === '/sign-in/set-up') {
      setUpCache = res.headers()['cache-control'];
    }
  });

  await stepOneInBrowser(page, world, 'PA2');
  const src = await page.getByRole('img', { name: QR_ALT }).getAttribute('src');
  expect(src?.startsWith('data:image/')).toBe(true);
  const secret = await shownSecret(page);
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(await currentCode(secret));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/sign-in\/recovery-codes$/);
  visited.push(page.url());
  const codes = (await page.locator('#recovery-codes li').allTextContents()).map((c) => c.trim());
  expect(codes).toHaveLength(10);
  const codesAnswer = await page.request.get('/sign-in/recovery-codes', { maxRedirects: 0 });
  expect(codesAnswer.headers()['cache-control']).toContain('no-store');
  expect(setUpCache).toContain('no-store');

  await page.getByRole('button', { name: 'I have saved the codes' }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  await changePassword(page, pa2.password, passwordOf(20));
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);

  const network = urls.filter((url) => !url.startsWith('data:'));
  for (const url of network) expect(url.startsWith(`${E2E_ORIGIN}/`), url).toBe(true);
  for (const url of [...network, ...visited]) {
    const plain = decodeURIComponent(url).toUpperCase().replaceAll(/[\s-]/g, '');
    expect(plain.includes(secret), url).toBe(false);
    for (const code of codes) expect(plain.includes(code.replaceAll('-', '')), url).toBe(false);
  }
});

test('TC-R1-24-18 a reload of the set-up page gives the 409 text and no secret', async ({
  page,
  world,
}) => {
  const pa2 = await world.seed('PA2');
  await stepOneInBrowser(page, world, 'PA2');
  await shownSecret(page);
  const stored = (): Promise<unknown> =>
    world.central(async (client) => {
      const result = await client.query<{ enc: unknown }>(
        'select totp_secret_enc as enc from public.staff_account where id = $1::uuid',
        [pa2.id],
      );
      return result.rows[0]?.enc;
    });
  const before = await stored();
  expect(before).not.toBeNull();

  const answer = page.waitForResponse(
    (res) => new URL(res.url()).pathname === ENROL && res.request().method() === 'POST',
  );
  await page.reload();
  expect((await answer).status()).toBe(409);
  await expect(
    page.getByText('The set-up has already started. Sign in again to start again.'),
  ).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /sign in/i })).toHaveAttribute(
    'href',
    /^\/sign-in(\?|$)/,
  );
  await expect(page.locator('#totp-secret')).toHaveCount(0);
  await expect(page.getByRole('img', { name: QR_ALT })).toHaveCount(0);
  expect(await stored()).toEqual(before);
});

test('TC-R1-24-19 a wrong code keeps the secret and the QR code', async ({ page, world }) => {
  await world.seed('PA2');
  await stepOneInBrowser(page, world, 'PA2');
  const secret = await shownSecret(page);
  const qr = page.getByRole('img', { name: QR_ALT });
  const src = await qr.getAttribute('src');
  const verify = page.waitForResponse(
    (res) => new URL(res.url()).pathname === `${ENROL}/verify` && res.request().method() === 'POST',
  );
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill('000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  expect((await verify).status()).toBe(401);
  await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
    WRONG_CODE,
  );
  expect(new URL(page.url()).pathname).toBe('/sign-in/set-up');
  expect(await shownSecret(page)).toBe(secret);
  await expect(qr).toHaveAttribute('src', src ?? '');

  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(await currentCode(secret));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/sign-in\/recovery-codes$/);
});

test('TC-R1-24-20 (a) a reload of the recovery codes shows no code', async ({ page, world }) => {
  await world.seed('PA2');
  const { codes } = await enrol(page, world);
  await page.reload();
  await expect(page.getByText('The recovery codes are shown only 1 time')).toBeVisible();
  const body = await page.content();
  for (const code of codes) expect(body.includes(code), code).toBe(false);
  await expect(page.getByRole('main').getByRole('link', { name: 'Continue' })).toHaveAttribute(
    'href',
    '/',
  );
});

test('TC-R1-24-20 (b) the back button after "I have saved the codes" shows no code', async ({
  page,
  world,
}) => {
  await world.seed('PA2');
  const { codes } = await enrol(page, world);
  await page.getByRole('button', { name: 'I have saved the codes' }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  // The back button loads /sign-in/recovery-codes from the server (no-store). Next.js changes
  // the history entry after the hydration of each page, so the test waits for the document of the
  // server and its content, not for the end of goBack().
  const answer = page.waitForResponse(
    (res) =>
      res.request().isNavigationRequest() &&
      new URL(res.url()).pathname === '/sign-in/recovery-codes',
  );
  await page.goBack();
  const body = await (await answer).text();
  await expect(page).toHaveURL(/\/sign-in\/recovery-codes$/);
  await expect(page.getByRole('main').getByRole('link', { name: 'Continue' })).toHaveAttribute(
    'href',
    '/',
  );
  await expect(page.locator('#recovery-codes')).toHaveCount(0);
  for (const code of codes) {
    expect(body.includes(code), code).toBe(false);
    await expect(page.locator('html'), code).not.toContainText(code);
  }
});

test('TC-R1-24-22 the password change: too short, not the same, then a good password', async ({
  page,
  world,
}) => {
  await world.seedST();
  const pa2 = await world.seed('PA2');
  await enrol(page, world);
  await page.getByRole('button', { name: 'I have saved the codes' }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  const puts = requestsOf(page, 'PUT', PASSWORD);
  const fields = [
    page.getByLabel('Current password'),
    page.getByRole('textbox', { name: 'New password', exact: true }),
    page.getByLabel('Repeat the new password'),
  ];

  // (a) 11 characters.
  const answer = page.waitForResponse(
    (res) => new URL(res.url()).pathname === PASSWORD && res.request().method() === 'PUT',
  );
  await changePassword(page, pa2.password, passwordOf(11));
  expect((await answer).status()).toBe(422);
  await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
    'Enter a password of 12 characters or more.',
  );
  for (const field of fields) await expect(field).toHaveValue('');
  expect(new URL(page.url()).pathname).toBe('/account/password');
  expect(puts).toHaveLength(1);

  // (c) The repeat has 1 other character: no request.
  const twelve = passwordOf(12);
  await changePassword(page, pa2.password, twelve, `${twelve.slice(0, 11)}#`);
  await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
    'The 2 new passwords are not the same.',
  );
  expect(puts).toHaveLength(1);

  // (b) 12 characters.
  await changePassword(page, pa2.password, twelve);
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  expect(puts).toHaveLength(2);
});

test('TC-R1-24-23 (a) the dashboard before the password change goes to /account/password', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA2');
  await enrol(page, world);
  const res = await page.request.get('/dashboard', { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(new URL(res.headers().location ?? '', E2E_ORIGIN).pathname).toBe('/account/password');
  const statistics = (await world.mRequests()).filter((req) =>
    req.path.startsWith('/admin/v1/dashboard'),
  );
  expect(statistics).toEqual([]);
});

test('TC-R1-24-74 the logs have no password, code, secret or token of the first sign-in', async ({
  page,
  context,
  world,
}) => {
  await world.seedST();
  const pa2 = await world.seed('PA2');
  const typed: string[] = [];
  await stepOneInBrowser(page, world, 'PA2');
  const pending = (await context.cookies()).find((cookie) => cookie.name === PENDING_COOKIE);
  const secret = await shownSecret(page);
  const code = await currentCode(secret);
  typed.push(code);
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/sign-in\/recovery-codes$/);
  const codes = (await page.locator('#recovery-codes li').allTextContents()).map((c) => c.trim());
  await page.getByRole('button', { name: 'I have saved the codes' }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  const n2 = passwordOf(20);
  await changePassword(page, pa2.password, n2);
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  const session = (await context.cookies()).find((cookie) => cookie.name === STAFF_COOKIE);
  await page.goto('/sign-out');
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in\?notice=signed-out$/);

  const secrets = [
    pa2.password,
    n2,
    secret,
    ...codes,
    ...codes.map((c) => c.replaceAll('-', '')),
    pending?.value ?? '',
    session?.value ?? '',
  ];
  for (const value of secrets) expect(value.length).toBeGreaterThan(5);
  const logs = [
    ...(await world.consoleLog()),
    ...(await world.mLog()).map((line) => JSON.stringify(line)),
  ];
  expect(logs.length).toBeGreaterThan(0);
  for (const value of secrets) {
    for (const line of logs) expect(line.includes(value), 'a secret is in a log line').toBe(false);
  }
  // A typed code is 6 digits: it counts only as a whole number (not a part of a time value).
  for (const value of typed) {
    const alone = new RegExp(`(?<![0-9])${value}(?![0-9])`);
    for (const line of logs) expect(alone.test(line), 'a code is in a log line').toBe(false);
  }
});
