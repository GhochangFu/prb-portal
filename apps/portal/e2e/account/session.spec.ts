// The end of the session on the contact pages: the log-in page with a safe return path
// (TC-R1-44-47) and the session warning p21 (TC-R1-44-48).
import type { Page, Response } from '@playwright/test';
import { A1, ORIGIN } from '../profile/world';
import { logInOnPage } from './flows';
import { record } from './recorder';
import { expect, test } from './support';

const ENDED_MOBILE = '/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended';
const ENDED_EMAIL = '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended';
const A1_TEXTS = ['ANANYA', '9876500001', 'ananya@example.test'];

function main(page: Page) {
  return page.getByRole('main');
}

// GET /candidate/v1/session: the times of the session (this route does not move the idle end).
function isSessionRead(res: Response): boolean {
  return res.url().endsWith('/candidate/v1/session') && res.request().method() === 'GET';
}

async function secondsLeft(res: Response): Promise<number> {
  expect(res.status()).toBe(200);
  return ((await res.json()) as { idleExpiresInSeconds: number }).idleExpiresInSeconds;
}

// A wait in Node.js (page.clock stops the timers of the page): the page sets its timers after an
// answer.
async function pause(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

test.describe('the end of the session on the contact pages', () => {
  test('TC-R1-44-47 an ended session goes to the log-in page with a safe return path', async ({
    page,
    browser,
    world,
    accounts,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const rec = record(page.context());
    await page.goto('/account/change-mobile');
    await main(page).locator('#new-value').fill('9876500021');
    await main(page).getByRole('button', { name: 'Continue', exact: true }).click();
    await accounts.endSessions();

    // (a)
    const refused = page.waitForResponse((res) =>
      res.url().endsWith('/candidate/v1/account/contact-change/otp'),
    );
    await main(page).getByRole('button', { name: 'Send OTP', exact: true }).click();
    expect((await refused).status()).toBe(401);
    await expect(page).toHaveURL(`${ORIGIN}${ENDED_MOBILE}`);
    await expect(
      main(page).getByRole('status').filter({ hasText: 'Your session ended. Log in again.' }),
    ).toBeVisible();
    expect(rec.requests.every((req) => !req.url.includes('9876500021'))).toBe(true);

    // (b)
    await logInOnPage(page, A1.mobile, A1.password);
    await expect(page).toHaveURL(`${ORIGIN}/account/change-mobile`);
    await expect(main(page).locator('#new-value')).toHaveValue('');

    // (c)
    const fresh = await browser.newContext({ baseURL: ORIGIN });
    for (const path of ['/account/change-mobile', '/account/change-email']) {
      const first = await fresh.request.get(path, { maxRedirects: 0 });
      expect([302, 303, 307, 308]).toContain(first.status());
      expect(first.headers().location).toBe(`/log-in?returnTo=${encodeURIComponent(path)}`);
      const body = await first.text();
      for (const value of A1_TEXTS) expect(body, value).not.toContain(value);
    }
    await fresh.close();
  });

  test('TC-R1-44-48 the session warning comes 2 minutes before the end', async ({
    page,
    world,
    accounts,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    // The page clock runs ahead of the clock of the services: before a step of the page clock, the
    // sessions in Redis get older by the same time (accounts.ageSessions).
    await page.clock.install();
    const read = page.waitForResponse(isSessionRead);
    await page.goto('/account/change-email');
    expect((await read).status()).toBe(200);

    // (a) 1 s before the warning time: no dialog.
    await page.clock.runFor(1_679_000);
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // (b) The warning time, but the idle end on the server is later (as after another call of the
    // page; here the sessions did not get older): the page reads the session again and shows no
    // dialog.
    const reread = page.waitForResponse(isSessionRead);
    await page.clock.runFor(1_000);
    const left = await secondsLeft(await reread);
    expect(left).toBeGreaterThan(120);
    await pause(500);
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // (c) The new warning time: the dialog opens.
    await accounts.ageSessions((left - 120) * 1000);
    await page.clock.runFor((left - 120) * 1000);
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toContainText('Your session ends in 2 minutes');
    const stay = dialog.getByRole('button', { name: 'Stay logged in', exact: true });
    await expect(stay).toBeFocused();
    for (let index = 0; index < 5; index += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => {
        const open = document.querySelector('dialog[open]');
        return open !== null && open.contains(document.activeElement);
      });
      expect(inside, `Tab ${String(index + 1)}`).toBe(true);
    }

    // (d) Stay logged in.
    await stay.focus();
    const extend = page.waitForResponse((res) =>
      res.url().endsWith('/candidate/v1/session/extend'),
    );
    const afterExtend = page.waitForResponse(isSessionRead);
    await page.keyboard.press('Enter');
    expect((await extend).status()).toBe(204);
    const idle = await secondsLeft(await afterExtend);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await pause(500);

    // (e) The warning of the new idle time, then its end: the log-in page.
    await accounts.ageSessions((idle - 60) * 1000);
    await page.clock.runFor((idle - 120) * 1000);
    await expect(page.locator('dialog[open]')).toContainText('Your session ends in 2 minutes');
    await pause(500);
    await accounts.ageSessions(60_000);
    await page.clock.runFor(60_000);
    await expect(page).toHaveURL(`${ORIGIN}${ENDED_EMAIL}`);
    await expect(
      main(page).getByRole('status').filter({ hasText: 'Your session ended. Log in again.' }),
    ).toBeVisible();
  });
});
