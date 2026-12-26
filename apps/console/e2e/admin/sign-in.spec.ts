// The sign-in screen of the console (R1-24 Task 9): /sign-in and the step to /sign-in/code, in
// Chromium. The browser calls the R1-07 routes of the admin group on the same origin (D1).
import { testPassword } from '@prb/testing';
import type { Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { signInInBrowser, stepOneInBrowser } from './pages';
import { E2E_ORIGIN } from './ports';
import { PENDING_COOKIE, SESSION, STAFF_COOKIE } from './world';

const CREDENTIALS = 'The e-mail address or the password is not correct.';
const UNAVAILABLE = 'The sign-in service is not available now. Try again later.';
const TOKEN = /[A-Za-z0-9_-]{43}/;

// The status of the next POST /admin/v1/session of the page.
function sessionAnswer(page: Page): Promise<number> {
  return page
    .waitForResponse(
      (res) => new URL(res.url()).pathname === SESSION && res.request().method() === 'POST',
    )
    .then((res) => res.status());
}

// The error state of the sign-in form after a refused sign-in (TC-R1-24-05).
async function expectRefused(page: Page, email: string, text: string): Promise<void> {
  const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
  await expect(summary).toContainText(text);
  await expect(summary).toBeFocused();
  await expect(page).toHaveTitle(/^Error: /);
  await expect(page.getByLabel('E-mail address')).toHaveValue(email);
  await expect(page.getByRole('textbox', { name: 'Password', exact: true })).toHaveValue('');
  await expect(page).toHaveURL(/\/sign-in(\?|$)/);
}

async function staffCookies(page: Page): Promise<string[]> {
  return (await page.context().cookies())
    .map((cookie) => cookie.name)
    .filter((name) => name === STAFF_COOKIE || name === PENDING_COOKIE);
}

test('TC-R1-24-03 PA1 signs in with the password and the code and sees the dashboard', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  const root = await page.request.get('/', { maxRedirects: 0 });
  expect(root.status()).toBe(303);
  expect(new URL(root.headers().location ?? '', E2E_ORIGIN).pathname).toBe('/sign-in');

  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2F$/);
  await stepOneInBrowser(page, world, 'PA1');
  expect(new URL(page.url()).pathname).toBe('/sign-in/code');
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(await world.code('PA1'));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  const header = page.getByRole('banner');
  await expect(header).toContainText('ANITA ROY');
  await expect(header).toContainText('PRB admin');
  await expect(header.getByRole('link', { name: 'Sign out' })).toBeVisible();
  // R1-29: PA1 has config.read, so the side navigation also has "Drive configuration". R1-28:
  // PA1 has audit.read, so it also has "Audit log". R1-26: PA1 has duplicate.read, so it also has
  // "Duplicate check". R1-68: PA1 has hold.decide, so it also has "Held applications".
  // R1-105: PA1 has candidate.contact_change, so it also has "Contact changes".
  // R1-107: PA1 has master.read, so it also has "Master data".
  // R1-114: PA1 has message.search, so it also has "Messages".
  const links = page.getByRole('navigation', { name: 'Console' }).getByRole('link');
  await expect(links).toHaveCount(8);
  await expect(links).toHaveText([
    'Dashboard',
    'Drive configuration',
    'Duplicate check',
    'Held applications',
    'Contact changes',
    'Messages',
    'Master data',
    'Audit log',
  ]);
  await expect(links.first()).toHaveAttribute('aria-current', 'page');
  await expect(links.nth(1)).not.toHaveAttribute('aria-current', 'page');
});

test('TC-R1-24-04 the session cookie has the R1-07 flags and no token is in the page', async ({
  page,
  context,
  world,
}) => {
  await world.seed('PA1');
  const urls: string[] = [];
  page.on('request', (req) => urls.push(req.url()));
  const html: string[] = [];
  page.on('response', (res) => {
    if (res.request().resourceType() === 'document') {
      void res
        .text()
        .then((text) => html.push(text))
        .catch(() => undefined);
    }
  });

  await stepOneInBrowser(page, world, 'PA1');
  html.push(await page.content());
  const pending = (await context.cookies()).find((cookie) => cookie.name === PENDING_COOKIE);
  expect(pending?.value).toMatch(TOKEN);
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(await world.code('PA1'));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
  html.push(await page.content());

  const cookies = await context.cookies();
  const session = cookies.find((cookie) => cookie.name === STAFF_COOKIE);
  expect(session).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    domain: '127.0.0.1',
  });
  expect(session?.value).toMatch(TOKEN);
  expect(cookies.some((cookie) => cookie.name === PENDING_COOKIE)).toBe(false);

  const stored = await page.evaluate(() => ({
    cookie: document.cookie,
    local: JSON.stringify(Object.entries(localStorage)),
    session: JSON.stringify(Object.entries(sessionStorage)),
  }));
  for (const value of Object.values(stored)) expect(value).not.toMatch(TOKEN);
  const tokens = [pending?.value ?? '', session?.value ?? ''];
  for (const token of tokens) {
    expect(token).not.toBe('');
    for (const url of urls) expect(url.includes(token), url).toBe(false);
    for (const text of html) expect(text.includes(token)).toBe(false);
  }
});

test('TC-R1-24-05 a wrong password and an unknown e-mail give the same page', async ({
  page,
  world,
}) => {
  const pa1 = await world.seed('PA1');
  const cases: [string, string][] = [
    [pa1.email, 'wrong-password-123'],
    ['nobody@prb.example.test', testPassword('q3')],
  ];
  for (const [email, password] of cases) {
    await page.goto('/sign-in');
    await page.getByLabel('E-mail address').fill(email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
    const status = sessionAnswer(page);
    await page.getByRole('button', { name: 'Sign in' }).click();
    expect(await status, email).toBe(401);
    await expectRefused(page, email, CREDENTIALS);
    expect(await staffCookies(page), email).toEqual([]);
  }
});

test('TC-R1-24-08 a stopped admin group gives the text with no technical detail', async ({
  page,
  world,
  control,
}) => {
  const pa1 = await world.seed('PA1');
  await control.mStop();
  await page.goto('/sign-in');
  await page.getByLabel('E-mail address').fill(pa1.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(pa1.password);
  const status = sessionAnswer(page);
  await page.getByRole('button', { name: 'Sign in' }).click();
  expect(await status).toBe(502);
  await expectRefused(page, pa1.email, UNAVAILABLE);
  expect(await page.content()).not.toContain('ECONNREFUSED');
  // The HTML has random names (chunk files, nonces) that can contain the digits of a port:
  // the check of the ports reads only the visible text.
  const text = await page.locator('body').innerText();
  for (const detail of ['3107', '3108']) {
    expect(text.includes(detail), detail).toBe(false);
  }
});

test('TC-R1-24-09 a VLE operator cannot sign in to the console', async ({ page, world }) => {
  const vo1 = await world.seed('VO1');
  await page.goto('/sign-in');
  await page.getByLabel('E-mail address').fill(vo1.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(vo1.password);
  const status = sessionAnswer(page);
  await page.getByRole('button', { name: 'Sign in' }).click();
  expect(await status).toBe(401);
  await expectRefused(page, vo1.email, CREDENTIALS);
  expect((await page.context().cookies()).some((cookie) => cookie.name === STAFF_COOKIE)).toBe(
    false,
  );
});

test('TC-R1-24-34 a PRB user with no function sees the notice and gets 403 on the dashboard', async ({
  page,
  world,
}) => {
  await world.seedST();
  // R1-25: PU1 has helpdesk.search (a built function now); PU5 (duplicate.review only) has none.
  await world.seed('PU5');
  await signInInBrowser(page, world, 'PU5');
  await expect(page).toHaveURL(`${E2E_ORIGIN}/`);
  await expect(
    page.getByText('Your account has no function in the console now. Ask a super admin.'),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Console' }).getByRole('link')).toHaveCount(0);
  await expectNoAxeViolations(page);

  const res = await page.goto('/dashboard?drive=kpsi26');
  expect(res?.status()).toBe(403);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'You do not have access to this page',
  );
  // The HTML has random names (chunk files, nonces) that can contain "165": the check of the
  // count reads only the visible text.
  expect(await page.locator('body').innerText()).not.toContain('165');
  // No drive list: the other ready drives are not in the page.
  const body = await page.content();
  expect(body).not.toContain('wbpc26');
  expect(body).not.toContain('kpc26');
  await expectNoAxeViolations(page);
});

test('TC-R1-24-77 the fields have labels, autocomplete and the error links', async ({
  page,
  world,
}) => {
  await world.seed('PA1');
  await world.seed('PA2');

  await page.goto('/sign-in');
  const email = page.getByLabel('E-mail address');
  const password = page.getByRole('textbox', { name: 'Password', exact: true });
  await expect(email).toHaveAttribute('type', 'email');
  await expect(email).toHaveAttribute('autocomplete', 'username');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveAttribute('autocomplete', 'current-password');

  await page.getByRole('button', { name: 'Sign in' }).click();
  const summary = page.getByRole('alert').filter({ hasText: 'There are 2 problems' });
  await expect(summary).toBeFocused();
  await expect(page).toHaveTitle(/^Error: /);
  for (const field of [email, password]) {
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    const id = await field.getAttribute('id');
    const described = (await field.getAttribute('aria-describedby')) ?? '';
    const error = page.locator(`[id="${described.split(' ').at(-1) ?? ''}"]`);
    const message = (await error.textContent()) ?? '';
    expect(message).not.toBe('');
    await expect(summary.getByRole('link', { name: message })).toHaveAttribute(
      'href',
      `#${id ?? ''}`,
    );
  }

  await world.stepOne(page, 'PA1');
  await page.goto('/sign-in/code');
  const code = page.getByRole('textbox', { name: 'Code', exact: true });
  await expect(code).toHaveAttribute('inputmode', 'numeric');
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code');

  await world.stepOne(page, 'PA2');
  await page.goto('/sign-in/set-up');
  const setUpCode = page.getByRole('textbox', { name: 'Code', exact: true });
  await expect(setUpCode).toHaveAttribute('inputmode', 'numeric');
  await expect(setUpCode).toHaveAttribute('autocomplete', 'one-time-code');

  await world.logIn(page, 'PA1');
  await page.goto('/account/password');
  await expect(page.getByLabel('Current password')).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
  for (const label of ['New password', 'Repeat the new password']) {
    await expect(page.getByRole('textbox', { name: label, exact: true })).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
  }
});
