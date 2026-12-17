// The console pages of the staff password reset (R1-45 Task 10): the link on /sign-in, the
// e-mail page /sign-in/forgot and the code page /sign-in/forgot/code. The code comes from the
// recorder notifier of M (control.resetCode; planner decision P10). The e-mail and the token stay
// in the memory of the page (planner decision P9). After the reset the sign-in still asks the
// code of the authenticator app.
import { testPassword } from '@prb/testing';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import type { Control } from './control';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import { STAFF_COOKIE, type World } from './world';

const PA1_EMAIL = 'pa1@prb.example.test';
const NOBODY = 'nobody@prb.example.test';
const SENT =
  'If this e-mail address belongs to a staff account that can reset its password, we sent a code to it. The code is valid for 10 minutes.';
const NOTICE =
  'Your password is changed. Sign in with your new password and your authenticator app.';
const CODE_INVALID =
  'The code is not correct or has ended. Check the e-mail or ask for a new code.';
const MISMATCH = 'The 2 passwords are not the same.';
const TOO_SHORT = 'Enter a password of 12 characters or more.';
const WAIT = 'Too many tries. Try again after 1 minute.';
const ENDED = 'Your session has ended. Sign in again.';
const RESET = '/admin/v1/password-reset/';
const SECOND = 1000;

// The paths of the reset calls of the page (the calls to M), in their order.
function recordResetCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith(RESET) && req.method() === 'POST') calls.push(path.slice(RESET.length));
  });
  return calls;
}

function summaryOf(page: Page) {
  return page.getByRole('alert').filter({ hasText: 'There is a problem' });
}

function codeField(page: Page) {
  return page.getByRole('textbox', { name: 'Code', exact: true });
}

function newPasswordField(page: Page) {
  return page.getByRole('textbox', { name: 'New password', exact: true });
}

function repeatField(page: Page) {
  return page.getByRole('textbox', { name: 'Repeat the new password', exact: true });
}

// "Send code" on /sign-in/forgot for the e-mail. Gives the status of POST .../otp.
async function askCode(page: Page, email: string): Promise<number> {
  if (!page.url().startsWith('http') || new URL(page.url()).pathname !== '/sign-in/forgot') {
    await page.goto('/sign-in/forgot');
  }
  await page.getByLabel('E-mail address').fill(email);
  const answer = page.waitForResponse(
    (res) => new URL(res.url()).pathname === `${RESET}otp` && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Send code' }).click();
  return (await answer).status();
}

// The code page: the code, the new password and the repeat, then "Change password".
async function changePassword(
  page: Page,
  code: string,
  password: string,
  repeat = password,
): Promise<void> {
  await codeField(page).fill(code);
  await newPasswordField(page).fill(password);
  await repeatField(page).fill(repeat);
  await page.getByRole('button', { name: 'Change password' }).click();
}

// The flow of TC-R1-45-60 up to the notice: the code of PA1, then the new password.
async function resetInBrowser(page: Page, control: Control, password: string): Promise<void> {
  expect(await askCode(page, PA1_EMAIL)).toBe(202);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  await changePassword(page, await control.resetCode(PA1_EMAIL), password);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=password-reset`);
}

// The sign-in of PA1 with the password and the code of the authenticator app.
async function signInWith(page: Page, world: World, password: string): Promise<void> {
  await page.getByLabel('E-mail address').fill(PA1_EMAIL);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in\/code(\?|$)/);
  await codeField(page).fill(await world.code('PA1'));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
}

function hashOf(world: World, email: string): Promise<string> {
  return world.central(async (c) => {
    const result = await c.query<{ password_hash: string }>(
      'select password_hash from public.staff_account where email = $1',
      [email],
    );
    const hash = result.rows[0]?.password_hash;
    if (hash === undefined) throw new Error('no account');
    return hash;
  });
}

async function staffCookie(context: BrowserContext): Promise<boolean> {
  return (await context.cookies()).some((cookie) => cookie.name === STAFF_COOKIE);
}

function newContext(browser: Browser, headers?: Record<string, string>): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    ...(headers === undefined ? {} : { extraHTTPHeaders: headers }),
  });
}

test('TC-R1-45-60 PA1 resets the password on the console and the sign-in still asks the code', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await world.seed('PA1');
  const n1 = testPassword('staff');

  await page.goto('/sign-in');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reset your password');

  expect(await askCode(page, PA1_EMAIL)).toBe(202);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Enter the code and a new password',
  );
  await expect(page.getByText(SENT)).toBeVisible();

  await changePassword(page, await control.resetCode(PA1_EMAIL), n1);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=password-reset`);
  await expect(page.getByRole('status').filter({ hasText: NOTICE })).toBeVisible();

  // The reset gives no session: the sign-in asks the password and the code again.
  expect(await staffCookie(page.context())).toBe(false);
  await signInWith(page, world, n1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
});

test('TC-R1-45-61 a known and an unknown e-mail give the same page', async ({ browser, world }) => {
  await world.seed('PA1');
  const one = await newContext(browser);
  const two = await newContext(browser);
  try {
    const known = await one.newPage();
    const unknown = await two.newPage();
    const statuses = [await askCode(known, PA1_EMAIL), await askCode(unknown, NOBODY)];
    expect(statuses).toEqual([202, 202]);
    const view = async (page: Page) => {
      await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
      await expect(page.getByText(SENT)).toBeVisible();
      return {
        url: page.url(),
        h1: await page.getByRole('heading', { level: 1 }).innerText(),
        main: await page.getByRole('main').innerText(),
      };
    };
    expect(await view(unknown)).toEqual(await view(known));

    await changePassword(unknown, '123456', testPassword('staff'));
    const summary = summaryOf(unknown);
    await expect(summary).toContainText(CODE_INVALID);
    await expect(summary).toBeFocused();
    await expect(unknown).toHaveTitle(/^Error: /);
    const body = (await unknown.locator('body').innerText()).toLowerCase();
    for (const word of ['no account', 'not found', 'does not exist', NOBODY]) {
      expect(body).not.toContain(word);
    }
  } finally {
    await one.close();
    await two.close();
  }
});

test('TC-R1-45-62 (a) a wrong code empties the fields and marks the code field', async ({
  page,
  world,
}) => {
  await world.seed('PA1');
  const before = await hashOf(world, PA1_EMAIL);
  expect(await askCode(page, PA1_EMAIL)).toBe(202);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  await changePassword(page, '000000', testPassword('staff'));
  await expect(summaryOf(page)).toContainText(CODE_INVALID);
  await expect(codeField(page)).toHaveValue('');
  await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(newPasswordField(page)).toHaveValue('');
  await expect(repeatField(page)).toHaveValue('');
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  expect(await hashOf(world, PA1_EMAIL)).toBe(before);
});

test('TC-R1-45-62 (b) a short password shows the rule at the new password field', async ({
  page,
  world,
  control,
}) => {
  await world.seed('PA1');
  const before = await hashOf(world, PA1_EMAIL);
  expect(await askCode(page, PA1_EMAIL)).toBe(202);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  await changePassword(page, await control.resetCode(PA1_EMAIL), 'Abcdefghij1');
  await expect(summaryOf(page)).toContainText(TOO_SHORT);
  const field = newPasswordField(page);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  const described = (await field.getAttribute('aria-describedby')) ?? '';
  const texts = await Promise.all(
    described
      .split(/\s+/)
      .filter((id) => id !== '')
      .map((id) => page.locator(`[id="${id}"]`).innerText()),
  );
  expect(texts.join(' ')).toContain(TOO_SHORT);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  expect(await hashOf(world, PA1_EMAIL)).toBe(before);
});

test('TC-R1-45-62 (c) 2 different passwords send no request', async ({ page, world, control }) => {
  await world.seed('PA1');
  const before = await hashOf(world, PA1_EMAIL);
  expect(await askCode(page, PA1_EMAIL)).toBe(202);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  const calls = recordResetCalls(page);
  await changePassword(
    page,
    await control.resetCode(PA1_EMAIL),
    testPassword('staff'),
    testPassword('staff'),
  );
  await expect(summaryOf(page)).toContainText(MISMATCH);
  expect(calls).toEqual([]);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  expect(await hashOf(world, PA1_EMAIL)).toBe(before);
});

test('TC-R1-45-62 (d) an ended code gives the code error', async ({ page, world, control }) => {
  await world.seed('PA1');
  const before = await hashOf(world, PA1_EMAIL);
  const t0 = await control.now();
  await control.clock(t0);
  expect(await askCode(page, PA1_EMAIL)).toBe(202);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  const code = await control.resetCode(PA1_EMAIL);
  await control.clock(t0 + 601 * SECOND);
  await changePassword(page, code, testPassword('staff'));
  await expect(summaryOf(page)).toContainText(CODE_INVALID);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  expect(await hashOf(world, PA1_EMAIL)).toBe(before);
});

// Presses Tab until the element is focused (at most 40 times).
async function tabTo(page: Page, name: string, role: 'textbox' | 'button' | 'link') {
  const target = page.getByRole(role, { name, exact: true });
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`no focus on "${name}"`);
}

test('TC-R1-45-63 the reset with the keyboard only, and axe on each new page', async ({
  page,
  world,
  control,
}) => {
  await world.seedST();
  await world.seed('PA1');
  const n1 = testPassword('staff');

  await page.goto('/sign-in');
  await expectNoAxeViolations(page);
  await tabTo(page, 'Forgot your password?', 'link');
  // Shift+Tab goes back to the button of the form: the link comes after the form.
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot`);
  await expectNoAxeViolations(page);
  const email = page.getByLabel('E-mail address');
  await expect(email).toHaveAttribute('type', 'email');
  await expect(email).toHaveAttribute('autocomplete', 'username');

  // An empty e-mail: the error.
  await tabTo(page, 'Send code', 'button');
  await page.keyboard.press('Enter');
  await expect(summaryOf(page)).toBeFocused();
  await expectNoAxeViolations(page);

  await tabTo(page, 'E-mail address', 'textbox');
  await page.keyboard.type(PA1_EMAIL);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  await expect(page.getByText(SENT)).toBeVisible();
  await expectNoAxeViolations(page);
  await expect(codeField(page)).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(codeField(page)).toHaveAttribute('inputmode', 'numeric');
  for (const field of [newPasswordField(page), repeatField(page)]) {
    await expect(field).toHaveAttribute('type', 'password');
    await expect(field).toHaveAttribute('autocomplete', 'new-password');
  }
  // Each field has a visible label.
  for (const id of ['code', 'password', 'confirm']) {
    await expect(page.locator(`label[for="${id}"]`)).toBeVisible();
  }

  // An empty form: the errors.
  await tabTo(page, 'Change password', 'button');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('alert').filter({ hasText: /There (is a problem|are \d+ problems)/ }),
  ).toBeFocused();
  await expectNoAxeViolations(page);

  await tabTo(page, 'Code', 'textbox');
  await page.keyboard.type(await control.resetCode(PA1_EMAIL));
  await page.keyboard.press('Tab');
  await page.keyboard.type(n1);
  await page.keyboard.press('Tab');
  await page.keyboard.type(n1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=password-reset`);
  await expect(page.getByRole('status').filter({ hasText: NOTICE })).toBeVisible();
  await expectNoAxeViolations(page);

  await tabTo(page, 'E-mail address', 'textbox');
  await page.keyboard.type(PA1_EMAIL);
  await page.keyboard.press('Tab');
  await page.keyboard.type(n1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in\/code(\?|$)/);
  await expect(codeField(page)).toBeFocused();
  await page.keyboard.type(await world.code('PA1'));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
});

test('TC-R1-45-64 no e-mail, code, token or password in a URL, the page or the storage', async ({
  page,
  world,
  control,
}) => {
  await world.seed('PA1');
  const n1 = testPassword('staff');
  const urls: string[] = [];
  const logs: string[] = [];
  const pages: string[] = [];
  page.on('request', (req) => urls.push(req.url()));
  page.on('framenavigated', (frame) => urls.push(frame.url()));
  page.on('console', (msg) => logs.push(msg.text()));
  const keep = async (): Promise<void> => {
    pages.push(await page.content());
  };

  await page.goto('/sign-in');
  await keep();
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot`);
  await keep();
  expect(await askCode(page, PA1_EMAIL)).toBe(202);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  await keep();
  const code = await control.resetCode(PA1_EMAIL);
  const verified = page.waitForResponse(
    (res) => new URL(res.url()).pathname === `${RESET}verify` && res.status() === 200,
  );
  await changePassword(page, code, n1);
  const token = ((await (await verified).json()) as { verificationToken: string })
    .verificationToken;
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=password-reset`);
  await keep();

  const storage = await page.evaluate(() => ({
    cookie: document.cookie,
    local: JSON.stringify(Object.entries(localStorage)),
    session: JSON.stringify(Object.entries(sessionStorage)),
  }));
  const secrets = [code, token, n1];
  for (const secret of secrets) {
    for (const url of urls) expect(url).not.toContain(secret);
    for (const html of pages) expect(html).not.toContain(secret);
    expect(storage.cookie).not.toContain(secret);
    expect(storage.local).not.toContain(secret);
    expect(storage.session).not.toContain(secret);
  }
  for (const url of urls) {
    expect(url).not.toContain(PA1_EMAIL);
    expect(url).not.toContain(encodeURIComponent(PA1_EMAIL));
  }
  const serverLog = await world.consoleLog();
  for (const text of [...logs, ...serverLog]) {
    for (const secret of [...secrets, PA1_EMAIL]) expect(text).not.toContain(secret);
  }
  expect(await staffCookie(page.context())).toBe(false);
});

test('TC-R1-45-65 the 6th request from 1 address shows the wait', async ({
  browser,
  world,
  control,
}) => {
  await world.seed('PA1');
  await control.mStart({ TRUST_PROXY_HOPS: '2' });
  const context = await newContext(browser, { 'x-forwarded-for': '203.0.113.7' });
  try {
    const page = await context.newPage();
    for (let n = 1; n <= 5; n += 1) {
      await page.goto('/sign-in/forgot');
      expect(await askCode(page, PA1_EMAIL), `try ${String(n)}`).toBe(202);
      await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
      await expect(page.getByText(SENT)).toBeVisible();
    }
    await page.goto('/sign-in/forgot');
    expect(await askCode(page, PA1_EMAIL)).toBe(429);
    await expect(summaryOf(page)).toContainText(WAIT);
    await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot`);
    const body = (await page.locator('body').innerText()).toLowerCase();
    expect(body).not.toContain(PA1_EMAIL);
    expect(body).not.toContain('account');
  } finally {
    await context.close();
  }
});

test('TC-R1-45-66 a double click sends 1 request for each step', async ({
  page,
  world,
  control,
}) => {
  await world.seed('PA1');
  const n1 = testPassword('staff');
  const calls = recordResetCalls(page);
  await page.goto('/sign-in/forgot');
  await page.getByLabel('E-mail address').fill(PA1_EMAIL);
  await page.getByRole('button', { name: 'Send code' }).dblclick();
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in/forgot/code`);
  await codeField(page).fill(await control.resetCode(PA1_EMAIL));
  await newPasswordField(page).fill(n1);
  await repeatField(page).fill(n1);
  await page.getByRole('button', { name: 'Change password' }).dblclick();
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=password-reset`);
  expect(calls).toEqual(['otp', 'verify', 'complete']);
});

test('TC-R1-45-67 the reset ends the session of another browser', async ({
  browser,
  world,
  control,
}) => {
  await world.seedST();
  await world.seed('PA1');
  const x = await newContext(browser);
  const y = await newContext(browser);
  try {
    const signedIn = await x.newPage();
    await world.logIn(signedIn, 'PA1');
    await signedIn.goto('/dashboard');
    await expect(signedIn.getByRole('heading', { level: 1 })).toHaveText('Dashboard');

    const other = await y.newPage();
    await resetInBrowser(other, control, testPassword('staff'));

    await signedIn
      .getByRole('navigation', { name: 'Console' })
      .getByRole('link', { name: 'Dashboard' })
      .click();
    await expect(signedIn).toHaveURL(
      `${E2E_ORIGIN}/sign-in?returnTo=%2Fdashboard&notice=session-ended`,
    );
    await expect(signedIn.getByText(ENDED)).toBeVisible();
    expect(await staffCookie(x)).toBe(false);
  } finally {
    await x.close();
    await y.close();
  }
});
