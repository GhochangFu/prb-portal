// The end of the session on the contact pages: the log-in page with a safe return path
// (TC-R1-44-47) and the session warning p21 (TC-R1-44-48).
import type { Page } from '@playwright/test';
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
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await page.clock.install();
    const read = page.waitForResponse(
      (res) => res.url().endsWith('/candidate/v1/session') && res.request().method() === 'GET',
    );
    await page.goto('/account/change-email');
    expect((await read).status()).toBe(200);

    // (a)
    await page.clock.runFor(1_679_000);
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // (b)
    await page.clock.runFor(1_000);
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

    // (c)
    await stay.focus();
    const extend = page.waitForResponse((res) =>
      res.url().endsWith('/candidate/v1/session/extend'),
    );
    const reread = page.waitForResponse(
      (res) => res.url().endsWith('/candidate/v1/session') && res.request().method() === 'GET',
    );
    await page.keyboard.press('Enter');
    expect((await extend).status()).toBe(204);
    const times = (await (await reread).json()) as { idleExpiresInSeconds: number };
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // (d)
    await page.clock.runFor(times.idleExpiresInSeconds * 1000);
    await expect(page).toHaveURL(`${ORIGIN}${ENDED_EMAIL}`);
    await expect(
      main(page).getByRole('status').filter({ hasText: 'Your session ended. Log in again.' }),
    ).toBeVisible();
  });
});
