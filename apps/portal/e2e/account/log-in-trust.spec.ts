// The trusted-device cookie of the log-in (R1-70): a browser that logged in before logs in during an
// account lock of R1-46, the log out ends the trust of its browser (owner decision Q4 = b), and a
// password change ends the trust of the other browsers of the account. The end of a browser
// session (the browser closes) is the clear of the session cookie of the context: the trust cookie
// has a Max-Age and stays.
// Each browser context has its own IP address (contextWithIp: 2 trusted hops, services.ts). The 20
// wrong logins of the lock go to the origin of the browser with the request client of Playwright,
// 1 client for each IP address.
import type { BrowserContext, Cookie, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { axeViolations } from '../helpers';
import { A1, ORIGIN } from '../profile/world';
import { contextWithIp, logInStatus, summary } from './flows';
import { record } from './recorder';
import { expect, NEWPW, test } from './support';

const TRUST_COOKIE = '__Host-prb_trust';
const SESSION_COOKIE = '__Host-prb_session';
const SESSION = '/candidate/v1/session';
const PASSWORD = '/candidate/v1/account/password';
const WRONG = 'Wrong-Password-1';
const WAIT = 'Too many wrong tries. Try again in';
// The life of the trust (LOGIN_TRUST_SECONDS, default 30 days).
const LIFE = 2_592_000;

function trustOf(cookies: Cookie[]): Cookie | undefined {
  return cookies.find((cookie) => cookie.name === TRUST_COOKIE);
}

// The attributes of the trust cookie of TC-R1-70-60: a host cookie of the portal for 30 days.
function expectTrustCookie(cookie: Cookie | undefined): void {
  expect(cookie).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    domain: new URL(ORIGIN).hostname,
  });
  const now = Date.now() / 1000;
  expect(cookie?.expires).toBeGreaterThanOrEqual(now + LIFE - 10);
  expect(cookie?.expires).toBeLessThanOrEqual(now + LIFE + 10);
}

// A log-in on /log-in that gives 200 and opens /profile.
async function logIn(page: Page, password: string): Promise<void> {
  await page.goto('/log-in');
  expect(await logInStatus(page, A1.mobile, password)).toBe(200);
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
}

// The log out with the control of the page (as TC-R1-44-76), clicked again until /log-in opens
// (a click before the page is ready does nothing).
async function logOut(page: Page): Promise<void> {
  await page.getByRole('banner').getByRole('link', { name: 'Log out' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/log-out`);
  await expect(async () => {
    if (page.url() === `${ORIGIN}/log-out`) {
      await page.getByRole('main').getByRole('button', { name: 'Log out', exact: true }).click();
    }
    await expect(page).toHaveURL(`${ORIGIN}/log-in?notice=logged-out`, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

// The end of the browser session: the session cookie goes, the trust cookie stays.
async function closeBrowserSession(context: BrowserContext): Promise<void> {
  await context.clearCookies({ name: SESSION_COOKIE });
  const cookies = await context.cookies();
  expect(cookies.some((item) => item.name === SESSION_COOKIE)).toBe(false);
  expect(trustOf(cookies)).toBeDefined();
}

// A lock of the account of A1: 1 wrong login from each of 198.51.100.<first> to
// 198.51.100.<first + 19>, with no cookie. Each answer is 401.
async function lockA1(playwright: PlaywrightWorkerArgs['playwright'], first = 1): Promise<void> {
  for (let n = first; n < first + 20; n += 1) {
    const client = await playwright.request.newContext({
      baseURL: ORIGIN,
      extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${String(n)}`, origin: ORIGIN },
    });
    try {
      const res = await client.post(SESSION, { data: { login: A1.mobile, password: WRONG } });
      expect(res.status(), `wrong login ${String(n)}`).toBe(401);
    } finally {
      await client.dispose();
    }
  }
}

async function closeAll(contexts: (BrowserContext | undefined)[]): Promise<void> {
  for (const context of contexts) await context?.close();
}

test.describe('the trusted device of the log-in', () => {
  test('TC-R1-70-60 a browser that logged in before logs in during an account lock', async ({
    browser,
    playwright,
    world,
    accounts,
  }) => {
    test.setTimeout(90_000);
    await world.seedAccount(A1);
    let x: BrowserContext | undefined;
    let y: BrowserContext | undefined;
    try {
      x = await contextWithIp(browser, '203.0.113.7');
      const rec = record(x);
      rec.addSecret(A1.password);
      const pageX = await x.newPage();
      await logIn(pageX, A1.password);
      const cookie = trustOf(await x.cookies());
      expectTrustCookie(cookie);
      rec.addSecret(cookie?.value ?? '');

      await closeBrowserSession(x);
      expect(trustOf(await x.cookies())?.value).toBe(cookie?.value);

      await lockA1(playwright);

      y = await contextWithIp(browser, '203.0.113.8');
      const pageY = await y.newPage();
      await pageY.goto('/log-in');
      expect(await logInStatus(pageY, A1.mobile, A1.password)).toBe(429);
      await expect(summary(pageY)).toContainText(WAIT);
      await expect(pageY).toHaveURL(`${ORIGIN}/log-in`);

      await logIn(pageX, A1.password);
      expect(await axeViolations(pageY)).toEqual([]);
      // No new text: no page names the trust.
      for (const page of [pageX, pageY]) {
        expect((await page.getByRole('main').innerText()).toLowerCase()).not.toContain('trust');
      }

      // The log out clears the trust cookie and ends the trust: a copy of the value (sent by a
      // request client from the address of X) does not pass the next lock.
      const last = trustOf(await x.cookies());
      expectTrustCookie(last);
      rec.addSecret(last?.value ?? '');
      await logOut(pageX);
      const afterOut = await x.cookies();
      expect(trustOf(afterOut)).toBeUndefined();
      expect(afterOut.some((item) => item.name === SESSION_COOKIE)).toBe(false);
      await lockA1(playwright, 21);
      const copy = await playwright.request.newContext({
        baseURL: ORIGIN,
        extraHTTPHeaders: {
          'x-forwarded-for': '203.0.113.7',
          origin: ORIGIN,
          cookie: `${TRUST_COOKIE}=${last?.value ?? ''}`,
        },
      });
      try {
        const res = await copy.post(SESSION, { data: { login: A1.mobile, password: A1.password } });
        expect(res.status()).toBe(429);
      } finally {
        await copy.dispose();
      }
      await rec.expectNoLeak(await accounts.logs());
    } finally {
      await closeAll([x, y]);
    }
  });

  test('TC-R1-70-61 a password change ends the trust of the other browser', async ({
    browser,
    playwright,
    world,
  }) => {
    test.setTimeout(120_000);
    await world.seedAccount(A1);
    let x: BrowserContext | undefined;
    let z: BrowserContext | undefined;
    try {
      x = await contextWithIp(browser, '203.0.113.7');
      z = await contextWithIp(browser, '203.0.113.9');
      const pageX = await x.newPage();
      const pageZ = await z.newPage();
      await logIn(pageX, A1.password);
      await logIn(pageZ, A1.password);
      await closeBrowserSession(z);

      // The portal has no page for the password change (R1-44 has the API route only): the change
      // goes through the request client of context X, which has the cookies of X and keeps the
      // cookies of the answer.
      const before = trustOf(await x.cookies())?.value;
      const change = await x.request.put(PASSWORD, {
        data: { currentPassword: A1.password, newPassword: NEWPW },
        headers: { origin: ORIGIN },
      });
      expect(change.status()).toBe(204);
      const renewed = trustOf(await x.cookies());
      expectTrustCookie(renewed);
      expect(renewed?.value).not.toBe(before);
      await closeBrowserSession(x);

      await lockA1(playwright);

      await pageZ.goto('/log-in');
      expect(await logInStatus(pageZ, A1.mobile, NEWPW)).toBe(429);
      await expect(summary(pageZ)).toContainText(WAIT);
      await expect(pageZ).toHaveURL(`${ORIGIN}/log-in`);

      await logIn(pageX, NEWPW);
    } finally {
      await closeAll([x, z]);
    }
  });
});
