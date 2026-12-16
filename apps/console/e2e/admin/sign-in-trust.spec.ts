// The trusted-device cookie of the staff sign-in (R1-70): a browser that signed in before (step 1
// and the code) signs in during an account lock of R1-46. A browser that did only step 1 has no
// trust. The sign-out clears the trust cookie of its browser (owner decision Q4 = b). The end of a
// browser session (the browser closes) is the clear of the session cookie of the context: the
// trust cookie has a Max-Age and stays. The test starts M with 2 trusted hops (TRUST_PROXY_HOPS=2), so that the X-Forwarded-For
// header of each browser context is its IP address (as TC-R1-46-63); the fixture `world` starts M
// again with the default settings before the next test.
import type { Browser, BrowserContext, Cookie, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, T0, UA } from './ports';
import { enterCode, signIn } from './sign-in-flows';
import { PENDING_COOKIE, SESSION, STAFF_COOKIE } from './world';

const TRUST_COOKIE = '__Host-prb_staff_trust';
const WAIT = 'Too many tries. Try again after 1 minute.';
// The life of the trust (STAFF_LOGIN_TRUST_SECONDS, default 30 days).
const LIFE = 2_592_000;

function contextWithIp(browser: Browser, ip: string): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    extraHTTPHeaders: { 'x-forwarded-for': ip },
  });
}

function trustOf(cookies: Cookie[]): Cookie | undefined {
  return cookies.find((cookie) => cookie.name === TRUST_COOKIE);
}

// The value of the pending cookie of step 1, or undefined.
function pendingOf(cookies: Cookie[]): string | undefined {
  return cookies.find((cookie) => cookie.name === PENDING_COOKIE)?.value;
}

// The code step, then the console home opens.
async function codeStep(page: Page, code: string): Promise<void> {
  expect(await enterCode(page, code)).toBe(204);
  await expect(page).not.toHaveURL(/\/sign-in/);
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign out' })).toBeVisible();
}

// "Sign out" in the header, then the button of /sign-out (repeated until the page leaves).
async function signOut(page: Page): Promise<void> {
  await page.getByRole('banner').getByRole('link', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-out$/);
  await expect(async () => {
    if (/\/sign-out$/.test(page.url())) {
      await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
    }
    await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=signed-out`, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

test('TC-R1-70-62 a staff browser that signed in before signs in during an account lock', async ({
  browser,
  playwright,
  world,
  control,
}) => {
  test.setTimeout(120_000);
  const sa1 = await world.seed('SA1');
  await control.mStart({ TRUST_PROXY_HOPS: '2' });
  await control.clock(T0);
  const contexts: BrowserContext[] = [];
  try {
    const x = await contextWithIp(browser, '203.0.113.7');
    const y = await contextWithIp(browser, '203.0.113.8');
    const w = await contextWithIp(browser, '203.0.113.9');
    contexts.push(x, y, w);
    const [pageX, pageY, pageW] = await Promise.all([x.newPage(), y.newPage(), w.newPage()]);

    // X signs in with the password and the code: the trust cookie is a host cookie for 30 days.
    await pageX.goto('/sign-in');
    expect((await signIn(pageX, sa1.email, sa1.password)).status).toBe(200);
    await codeStep(pageX, await world.code('SA1'));
    const cookie = trustOf(await x.cookies());
    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      domain: new URL(E2E_ORIGIN).hostname,
    });
    const now = Date.now() / 1000;
    expect(cookie?.expires).toBeGreaterThanOrEqual(now + LIFE - 10);
    expect(cookie?.expires).toBeLessThanOrEqual(now + LIFE + 10);
    // The browser session of X ends: the session cookie goes, the trust cookie stays.
    await x.clearCookies({ name: STAFF_COOKIE });
    const afterClose = await x.cookies();
    expect(trustOf(afterClose)?.value).toBe(cookie?.value);
    expect(afterClose.some((item) => item.name === STAFF_COOKIE)).toBe(false);

    // W does step 1 only, then leaves the code page: no trust.
    await pageW.goto('/sign-in');
    expect((await signIn(pageW, sa1.email, sa1.password)).status).toBe(200);
    await expect(pageW).toHaveURL(/\/sign-in\/code(\?|$)/);
    await pageW.goto('/sign-in');
    expect(trustOf(await w.cookies())).toBeUndefined();

    // The lock of SA1: 1 wrong step 1 from each of 198.51.100.1 to 198.51.100.20.
    for (let n = 1; n <= 20; n += 1) {
      const client = await playwright.request.newContext({
        baseURL: E2E_ORIGIN,
        userAgent: UA,
        extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${String(n)}`, origin: E2E_ORIGIN },
      });
      try {
        const res = await client.post(SESSION, {
          data: { email: sa1.email, password: 'wrong-password-123' },
        });
        expect(res.status(), `wrong step 1 ${String(n)}`).toBe(401);
      } finally {
        await client.dispose();
      }
    }
    // A new TOTP step; the lock of 60 s on the clock of M is still active.
    await control.clock(T0 + 30_000);

    // Y and W: the wait of R1-46, no code step and no new pending cookie.
    for (const [page, context] of [
      [pageY, y],
      [pageW, w],
    ] as const) {
      const pendingBefore = pendingOf(await context.cookies());
      await page.goto('/sign-in');
      expect((await signIn(page, sa1.email, sa1.password)).status).toBe(429);
      await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
        WAIT,
      );
      await expect(page).toHaveURL(/\/sign-in(\?|$)/);
      const cookies = await context.cookies();
      expect(pendingOf(cookies)).toBe(pendingBefore);
      expect(trustOf(cookies)).toBeUndefined();
    }
    // X: the trust passes the account lock, and the code step still comes. X comes last: a
    // sign-in that passes ends the lock of the account (R1-46).
    await pageX.goto('/sign-in');
    expect((await signIn(pageX, sa1.email, sa1.password)).status).toBe(200);
    await codeStep(pageX, await world.code('SA1'));
    expect(trustOf(await x.cookies())).toBeDefined();

    // The sign-out clears the trust cookie of X (and the API ends that trust).
    await signOut(pageX);
    const afterOut = await x.cookies();
    expect(trustOf(afterOut)).toBeUndefined();
    expect(afterOut.some((item) => item.name === STAFF_COOKIE)).toBe(false);
  } finally {
    for (const context of contexts) await context.close();
  }
});
