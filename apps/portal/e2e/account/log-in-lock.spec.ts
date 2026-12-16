// The wait message of the login limit on the log-in page (R1-46): the wait after 5 wrong tries from
// 1 IP address, in English and in Bengali, and the owner who logs in from another IP address while
// the first address waits. Each browser context has its own IP address: the e2e stack has 2
// trusted hops (TRUST_PROXY_HOPS=2, services.ts), and the X-Forwarded-For header of the context is
// the entry of the first trusted proxy (the CDN of design §16.1).
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { axeViolations } from '../helpers';
import { A1, ORIGIN } from '../profile/world';
import { isSessionPost, logInStatus, summary } from './flows';
import { record } from './recorder';
import { expect, test } from './support';

// The expected wait text of a Retry-After of 45 to 60 s, as literal text (not the product helper
// formatWait): 60 s is "1 minute", less is "<n> seconds".
function waitEn(seconds: number): string {
  return seconds === 60 ? '1 minute' : `${String(seconds)} seconds`;
}

// The same in Bengali: Bengali digits and the unit words of account.bn.json.
function waitBn(seconds: number): string {
  if (seconds === 60) return '১ মিনিট';
  const digits = String(seconds).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'.charAt(Number(d)));
  return `${digits} সেকেন্ড`;
}

const WRONG = 'Wrong-Password-1';
const LOGIN_FAILED =
  'The mobile number, registration number or password is wrong. Check them and try again.';

function contextWithIp(browser: Browser, ip: string): Promise<BrowserContext> {
  return browser.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { 'x-forwarded-for': ip } });
}

// The Retry-After values of the 429 answers of POST /candidate/v1/session of the page.
function retryAfterOf(page: Page): string[] {
  const values: string[] = [];
  page.on('response', (res) => {
    if (isSessionPost(res.request().method(), res.url()) && res.status() === 429) {
      values.push(res.headers()['retry-after'] ?? '');
    }
  });
  return values;
}

// 5 wrong log-ins of A1, then 1 with the right password: the 6th gives 429. Gives the seconds of
// its Retry-After (45 to 60).
async function waitAfterFiveWrong(page: Page): Promise<number> {
  const retryAfter = retryAfterOf(page);
  for (let index = 0; index < 5; index += 1) {
    expect(await logInStatus(page, A1.mobile, WRONG)).toBe(401);
  }
  expect(await logInStatus(page, A1.mobile, A1.password)).toBe(429);
  const seconds = Number(retryAfter[0]);
  expect(seconds).toBeGreaterThanOrEqual(45);
  expect(seconds).toBeLessThanOrEqual(60);
  return seconds;
}

test.describe('the wait message of the login limit', () => {
  test('TC-R1-46-60 the log-in page shows the wait after 5 wrong tries', async ({
    browser,
    world,
    accounts,
  }) => {
    await world.seedAccount(A1);
    const context = await contextWithIp(browser, '203.0.113.7');
    const rec = record(context);
    rec.addSecret(A1.password);
    const page = await context.newPage();
    await page.goto('/log-in');
    const retryAfter = retryAfterOf(page);
    for (let index = 0; index < 5; index += 1) {
      expect(await logInStatus(page, A1.mobile, WRONG)).toBe(401);
      await expect(summary(page)).toContainText(LOGIN_FAILED);
    }
    expect(await logInStatus(page, A1.mobile, A1.password)).toBe(429);
    const seconds = Number(retryAfter[0]);
    expect(seconds).toBeGreaterThanOrEqual(45);
    expect(seconds).toBeLessThanOrEqual(60);
    await expect(summary(page)).toContainText(
      `Too many wrong tries. Try again in ${waitEn(seconds)}.`,
    );
    const main = page.getByRole('main');
    await expect(main).not.toContainText(LOGIN_FAILED);
    await expect(main).not.toContainText('Welcome');
    await expect(page).toHaveURL(`${ORIGIN}/log-in`);
    await rec.expectNoLeak(await accounts.logs());
    await context.close();
  });

  test('TC-R1-46-61 the wait message is in Bengali with Bengali digits', async ({
    browser,
    world,
  }) => {
    test.setTimeout(60_000);
    await world.seedAccount(A1);
    const context = await contextWithIp(browser, '203.0.113.8');
    const page = await context.newPage();
    await page.goto('/bn/log-in');
    const seconds = await waitAfterFiveWrong(page);
    const box = summary(page);
    await expect(box).toContainText(
      `অনেকবার ভুল চেষ্টা হয়েছে। ${waitBn(seconds)} পরে আবার চেষ্টা করুন।`,
    );
    expect(await box.innerText()).not.toMatch(/[0-9]/);
    await expect(page).toHaveURL(`${ORIGIN}/bn/log-in`);
    expect(await axeViolations(page)).toEqual([]);
    await context.close();
  });

  test('TC-R1-46-62 the owner logs in from another IP address while the first address waits', async ({
    browser,
    world,
  }) => {
    await world.seedAccount(A1);
    const x = await contextWithIp(browser, '203.0.113.7');
    const pageX = await x.newPage();
    await pageX.goto('/log-in');
    const retryAfter = retryAfterOf(pageX);
    for (let index = 0; index < 5; index += 1) {
      expect(await logInStatus(pageX, A1.mobile, WRONG)).toBe(401);
    }
    expect(await logInStatus(pageX, A1.mobile, WRONG)).toBe(429);
    await expect(summary(pageX)).toContainText(
      `Too many wrong tries. Try again in ${waitEn(Number(retryAfter[0]))}.`,
    );

    const y = await contextWithIp(browser, '203.0.113.8');
    const pageY = await y.newPage();
    const statuses: number[] = [];
    pageY.on('response', (res) => {
      if (isSessionPost(res.request().method(), res.url())) statuses.push(res.status());
    });
    await pageY.goto('/log-in');
    expect(await logInStatus(pageY, A1.mobile, A1.password)).toBe(200);
    await expect(pageY).toHaveURL(`${ORIGIN}/profile`);
    await expect(pageY.getByRole('main').getByText('ANANYA MONDAL').first()).toBeVisible();
    await expect(pageY.getByRole('main')).not.toContainText('Too many wrong tries');
    expect(statuses.at(-1)).toBe(200);
    await x.close();
    await y.close();
  });
});
