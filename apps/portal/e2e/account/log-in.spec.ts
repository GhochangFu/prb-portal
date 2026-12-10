// The log-in page (R1-44 Task 8, ux p06): the log-in with the mobile number or the registration
// number, the same error for each wrong value (Review Focus 5), the lock, the bot check, the safe
// return path and the page of a candidate who is logged in.
import type { Browser, Page, Response } from '@playwright/test';
import { V390 } from '../helpers';
import { A1, ORIGIN } from '../profile/world';
import { logInOnPage } from './flows';
import { record } from './recorder';
import { expect, isFontFile, test } from './support';

const SESSION = '/candidate/v1/session';
const CHALLENGE = '/candidate/v1/bot-check/challenge';
const SESSION_COOKIE = '__Host-prb_session';
const WRONG = 'Wrong-Password-1';
const LOGIN_FAILED =
  'The mobile number, registration number or password is wrong. Check them and try again.';
const LOCKED = 'Too many wrong tries. Try again in 15 minutes.';

function pathOf(url: string): string {
  return new URL(url).pathname;
}

function isSessionPost(method: string, url: string): boolean {
  return method === 'POST' && pathOf(url) === SESSION;
}

// The answer of the next POST /candidate/v1/session of the page.
function nextLogIn(page: Page): Promise<Response> {
  return page.waitForResponse((res) => isSessionPost(res.request().method(), res.url()));
}

// Types the values, selects Log in and gives the status of the last answer of the log-in (after
// a bot check: the answer of the solved request).
async function logInStatus(page: Page, login: string, password: string): Promise<number> {
  const statuses: number[] = [];
  const listener = (res: Response): void => {
    if (isSessionPost(res.request().method(), res.url())) statuses.push(res.status());
  };
  page.on('response', listener);
  try {
    const first = nextLogIn(page);
    await logInOnPage(page, login, password);
    if ((await first).status() === 428) {
      await expect.poll(() => statuses.length, { timeout: 30_000 }).toBe(2);
    }
    return statuses.at(-1) ?? 0;
  } finally {
    page.off('response', listener);
  }
}

function summary(page: Page) {
  return page.getByRole('main').getByRole('alert');
}

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: ORIGIN });
  return context.newPage();
}

test.describe('the log-in page', () => {
  test('TC-R1-44-40 a candidate logs in with the mobile number', async ({
    browser,
    world,
    accounts,
  }) => {
    await world.seedAccount(A1);
    const context = await browser.newContext({ baseURL: ORIGIN, viewport: V390 });
    const rec = record(context);
    rec.addSecret(A1.password);
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('banner').getByRole('link', { name: 'Log in' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/log-in`);

    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Log in');
    await expect(
      page.getByRole('textbox', { name: 'Mobile number or registration number' }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Password', exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute(
      'href',
      '/reset-password',
    );
    await expect(main.getByText('Are you a new user?')).toBeVisible();
    await expect(main.getByRole('link', { name: 'Sign up', exact: true })).toHaveAttribute(
      'href',
      '/sign-up',
    );
    await expect(main.getByText('Cannot log in?')).toBeVisible();

    await logInOnPage(page, '98765 00001', A1.password);
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    // At V390 the name of the header is hidden; the page shows it in main.
    await expect(page.getByRole('main').getByText('ANANYA MONDAL').first()).toBeVisible();

    const posts = rec.requests.filter((req) => isSessionPost(req.method, req.url));
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]?.body ?? '{}')).toEqual({
      login: '98765 00001',
      password: A1.password,
    });
    expect(
      rec.answers.filter((res) => pathOf(res.url) === SESSION).map((res) => res.status),
    ).toEqual([200]);

    const session = (await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE);
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'Log out' })).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Log in' })).toHaveCount(0);
    await rec.expectNoLeak(await accounts.logs());
    await context.close();
  });

  test('TC-R1-44-41 the registration number in small letters logs in', async ({ page, world }) => {
    await world.seedAccount(A1);
    expect(await logInStatus(page, 'wbprb26r0000001', A1.password)).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
  });

  test('TC-R1-44-42 the error does not tell which value is wrong', async ({ browser, world }) => {
    await world.seedAccount(A1);
    const mains: string[] = [];
    for (const login of ['9876500001', '9876500099', 'WBPRB26R0009999']) {
      const page = await newPage(browser);
      expect(await logInStatus(page, login, WRONG), login).toBe(401);
      const box = summary(page);
      await expect(box).toContainText(LOGIN_FAILED);
      await expect(box).toBeFocused();
      await expect(
        page.getByRole('textbox', { name: 'Mobile number or registration number' }),
      ).toHaveValue(login);
      await expect(page.getByRole('textbox', { name: 'Password', exact: true })).toHaveValue('');
      mains.push((await page.locator('main').innerHTML()).split(login).join(''));
      await page.context().close();
    }
    expect(mains[1]).toBe(mains[0]);
    expect(mains[2]).toBe(mains[0]);
  });

  test('TC-R1-44-43 the log-in form checks the values in the browser', async ({ page, world }) => {
    await world.seedAccount(A1);
    const posts: string[] = [];
    page.on('request', (req) => {
      if (isSessionPost(req.method(), req.url())) posts.push(req.url());
    });
    await page.goto('/log-in');
    // (a) Both fields empty.
    await page.getByRole('main').getByRole('button', { name: 'Log in' }).click();
    const box = summary(page);
    await expect(box.getByRole('link')).toHaveText([
      'Enter your mobile number or registration number',
      'Enter your password',
    ]);
    // (b) 12345.
    await logInOnPage(page, '12345', WRONG);
    await expect(box).toContainText(
      'Enter your 10-digit mobile number or your registration number, like WBPRB26R0412887',
    );
    // (c) A password of 129 code points.
    await logInOnPage(page, '9876500001', 'a'.repeat(129));
    await expect(box).toContainText(LOGIN_FAILED);
    await expect(page.getByText('Check the details that you entered and try again.')).toHaveCount(
      0,
    );
    expect(posts).toEqual([]);
  });

  test('TC-R1-44-44 the log-in lock shows the wait', async ({ page, browser, world }) => {
    await world.seedAccount(A1);
    const retryAfter: string[] = [];
    page.on('response', (res) => {
      if (isSessionPost(res.request().method(), res.url()) && res.status() === 429) {
        retryAfter.push(res.headers()['retry-after'] ?? '');
      }
    });
    for (let index = 0; index < 5; index += 1) {
      expect(await logInStatus(page, '9876500001', WRONG)).toBe(401);
      await expect(summary(page)).toContainText(LOGIN_FAILED);
    }
    const first = nextLogIn(page);
    expect(await logInStatus(page, '9876500001', A1.password)).toBe(429);
    expect((await first).status()).toBe(428);
    const seconds = Number(retryAfter[0]);
    expect(seconds).toBeGreaterThanOrEqual(890);
    expect(seconds).toBeLessThanOrEqual(900);
    await expect(summary(page)).toContainText(LOCKED);
    await expect(page).toHaveURL(`${ORIGIN}/log-in`);
    await expect(page.getByRole('main')).not.toContainText(LOGIN_FAILED);

    const other = await newPage(browser);
    for (let index = 0; index < 5; index += 1) {
      expect(await logInStatus(other, '9876500099', WRONG)).toBe(401);
    }
    expect(await logInStatus(other, '9876500099', WRONG)).toBe(429);
    await expect(summary(other)).toContainText(LOCKED);
    await other.context().close();
  });

  test('TC-R1-44-45 the return path is safe', async ({ browser, world }) => {
    await world.seedAccount(A1);
    const cases: [string, string][] = [
      ['/log-in?returnTo=%2Fprofile', '/profile'],
      ['/bn/log-in?returnTo=%2Fbn%2Fprofile', '/bn/profile'],
      // R1-13 lead decision C2: a candidate who came from the drive list returns there.
      ['/log-in?returnTo=%2Fdrives', '/drives'],
      ['/bn/log-in?returnTo=%2Fbn%2Fdrives', '/bn/drives'],
      ['/log-in?returnTo=https%3A%2F%2Fevil.example%2F', '/profile'],
      ['/log-in?returnTo=%2F%2Fevil.example%2Fx', '/profile'],
      ['/log-in?returnTo=%2F%5Cevil.example', '/profile'],
      ['/log-in?returnTo=javascript%3Aalert(1)', '/profile'],
      ['/log-in?returnTo=%2Flog-out', '/profile'],
    ];
    for (const [start, end] of cases) {
      const context = await browser.newContext({ baseURL: ORIGIN });
      const rec = record(context);
      const page = await context.newPage();
      const dialogs: string[] = [];
      page.on('dialog', (dialog) => {
        dialogs.push(dialog.message());
        void dialog.dismiss();
      });
      await page.goto(start);
      await page.locator('#login').fill(A1.mobile);
      await page.locator('#password').fill(A1.password);
      await page.locator('main button[type="submit"]').click();
      await expect(page, start).toHaveURL(`${ORIGIN}${end}`);
      expect(dialogs, start).toEqual([]);
      for (const req of rec.requests) {
        expect(new URL(req.url).host, start).toBe('localhost:3100');
      }
      for (const res of rec.answers) {
        const location = res.headers.location;
        if (location === undefined) continue;
        expect(location, start).toMatch(/^\/(?![/\\])/);
      }
      await context.close();
    }
  });

  test('TC-R1-44-46 a logged-in candidate does not see the log-in page', async ({
    page,
    context,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const before = (await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE);
    const rec = record(context);
    const cases: [string, string][] = [
      ['/log-in', '/profile'],
      ['/log-in?returnTo=%2Faccount%2Fchange-email', '/account/change-email'],
      ['/bn/log-in', '/bn/profile'],
      ['/sign-up', '/profile'],
      ['/reset-password', '/profile'],
    ];
    for (const [start, end] of cases) {
      const answers: { status: number; location: string | undefined }[] = [];
      const listener = (res: Response): void => {
        if (res.request().resourceType() === 'document') {
          answers.push({ status: res.status(), location: res.headers().location });
        }
      };
      page.on('response', listener);
      await page.goto(start);
      page.off('response', listener);
      expect([303, 307], start).toContain(answers[0]?.status);
      expect(answers[0]?.location, start).toBe(end);
      await expect(page, start).toHaveURL(`${ORIGIN}${end}`);
      await expect(page.locator('#password')).toHaveCount(0);
    }
    const sent = rec.requests.filter(
      (req) =>
        req.method === 'POST' &&
        (pathOf(req.url) === SESSION || pathOf(req.url).startsWith('/candidate/v1/registration')),
    );
    expect(sent).toEqual([]);
    const after = (await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE);
    expect(after?.value).toBe(before?.value);
  });

  test('TC-R1-44-51 a double click sends 1 log-in and counts 1 failure', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    let held = false;
    await page.route(`**${SESSION}`, async (route) => {
      if (held || route.request().method() !== 'POST') {
        await route.continue();
        return;
      }
      held = true;
      // The first log-in waits 1 s before it goes to C.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    const posts: string[] = [];
    page.on('request', (req) => {
      if (isSessionPost(req.method(), req.url())) posts.push(req.url());
    });
    await page.goto('/log-in');
    await page
      .getByRole('textbox', { name: 'Mobile number or registration number' })
      .fill('9876500001');
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(WRONG);
    const button = page.getByRole('main').getByRole('button', { name: 'Log in' });
    const first = nextLogIn(page);
    await button.dblclick();
    await page.keyboard.press('Enter');
    await expect(page.locator('main button[type="submit"]')).toHaveAttribute('aria-busy', 'true');
    expect((await first).status()).toBe(401);
    await expect(summary(page)).toContainText(LOGIN_FAILED);
    expect(posts).toHaveLength(1);
    await page.unroute(`**${SESSION}`);

    for (let index = 0; index < 4; index += 1) {
      expect(await logInStatus(page, '9876500001', WRONG)).toBe(401);
    }
    expect(await logInStatus(page, '9876500001', WRONG)).toBe(429);
  });

  test('TC-R1-44-52 the log-in solves the bot check', async ({
    page,
    browser,
    world,
    accounts,
  }) => {
    await world.seedAccount(A1);
    await accounts.useUpBotCheck(page, 'login');
    const statuses: number[] = [];
    const challenges: string[] = [];
    page.on('response', (res) => {
      if (isSessionPost(res.request().method(), res.url())) statuses.push(res.status());
    });
    page.on('request', (req) => {
      if (pathOf(req.url()) === CHALLENGE) challenges.push(req.postData() ?? '');
    });
    await page.goto('/log-in');
    await logInOnPage(page, A1.mobile, A1.password);
    await expect(page).toHaveURL(`${ORIGIN}/profile`, { timeout: 30_000 });
    expect(statuses).toEqual([428, 200]);
    expect(challenges.map((body) => JSON.parse(body) as unknown)).toEqual([{ action: 'login' }]);

    // The 428 counted no failure: 5 wrong log-ins are necessary for the lock.
    const other = await newPage(browser);
    for (let index = 0; index < 5; index += 1) {
      expect(await logInStatus(other, A1.mobile, WRONG)).toBe(401);
    }
    expect(await logInStatus(other, A1.mobile, WRONG)).toBe(429);
    await other.context().close();
  });

  test('TC-R1-44-38 (a) with no JavaScript the log-in form sends nothing', async ({
    browser,
    world,
  }) => {
    await world.seedAccount(A1);
    const context = await browser.newContext({ baseURL: ORIGIN, javaScriptEnabled: false });
    const page = await context.newPage();
    const urls: string[] = [];
    const methods: string[] = [];
    page.on('request', (req) => {
      urls.push(req.url());
      // A font file loads when a text first needs it: it is not a send of the form.
      if (!isFontFile(req)) methods.push(`${req.method()} ${pathOf(req.url())}`);
    });
    await page.goto('/log-in');
    await expect(page.locator('main button[type="submit"]')).toBeDisabled();
    // The text engine of Playwright skips a noscript element, so the test reads the notice.
    await expect(page.locator('main .rb-notice-warning')).toHaveText(
      'Turn on JavaScript in your browser to use this page.',
    );
    const count = methods.length;
    await page.locator('#login').fill('9876500001');
    await page.locator('#password').fill(A1.password);
    await page.locator('#password').press('Enter');
    await page.waitForTimeout(1000);
    expect(methods.slice(count)).toEqual([]);
    for (const url of urls) {
      expect(url).not.toContain(A1.password);
      expect(new URL(url).search).not.toContain('9876500001');
    }
    await context.close();
  });

  test('TC-R1-44-81 (log-in) the pages have the language, 1 h1 and the title', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    await page.goto('/log-in');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page).toHaveTitle('Log in – WBPRB');
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await page.getByRole('main').getByRole('button', { name: 'Log in' }).click();
    await expect(summary(page)).toBeVisible();
    await expect(page).toHaveTitle('Error: Log in – WBPRB');

    await page.goto('/bn/log-in');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.locator('h1')).toHaveCount(1);

    await world.logIn(page, A1);
    await page.goto('/log-out');
    await expect(page).toHaveTitle('Log out – WBPRB');
    await expect(page.locator('h1')).toHaveCount(1);
    for (const role of ['banner', 'navigation', 'main', 'contentinfo'] as const) {
      await expect(page.getByRole(role).first(), role).toBeVisible();
    }
  });
});
