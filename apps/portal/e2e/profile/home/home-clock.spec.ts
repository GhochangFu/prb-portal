// The last minute of an advertisement on the home page (R1-97 Task A10): the state comes from the
// clock of the service, and an open page has the exact last date and time.
import type { Page } from '@playwright/test';
import { logInOnPage } from '../../account/flows';
import { P1 } from '../drives/drives-world';
import { ORIGIN } from '../world';
import { expect, NAMES, panels, test, tile } from './home-world';

const LAST_MINUTE = '2024-03-29T18:29:30.000Z';
const END = '2024-03-29T18:30:00.000Z';
const KP = NAMES.kp_cons_2024;

/** The markup of `main` after the start of the client script. */
async function mainHtml(page: Page): Promise<string> {
  await page.goto('/');
  await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
  await expect(page.locator('.rb-home-search[hidden]')).toHaveCount(0);
  return page.locator('main').evaluate((main) => main.outerHTML);
}

/** The page has the open advertisement kp_cons_2024 in the banner, in its last minute. */
async function expectLastMinute(page: Page): Promise<void> {
  const panel = page.locator('.rb-home-hero article');
  await expect(panel.getByRole('heading')).toHaveText(KP);
  await expect(panel.getByText('Open now', { exact: true })).toBeVisible();
  await expect(tile(panel, 'Time left')).toHaveText('less than 1 minute');
  await expect(panel.locator('time')).toHaveText('29 March 2024, 11:59 pm');
  await expect(page.locator('.rb-home-notice').filter({ hasText: KP })).toHaveCount(2);
}

test('TC-R1-97-31 the last minute', async ({ page, browser, drives }) => {
  await drives.setClock(LAST_MINUTE);
  const before = await mainHtml(page);
  await expectLastMinute(page);

  // A browser with another clock gets the same page.
  const context = await browser.newContext({ baseURL: ORIGIN });
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date('2030-01-01T06:30:00.000Z'));
  expect(await mainHtml(other)).toBe(before);
  expect(await other.evaluate(() => new Date().getUTCFullYear())).toBe(2030);

  await drives.setClock(END);
  await page.reload();
  await expect(panels(page)).toHaveCount(2);
  await expect(panels(page).first().getByRole('heading')).toHaveText(NAMES.wbp_cons_2024);
  await expect(page.locator('main')).not.toContainText(KP);
  expect(await mainHtml(other)).toBe(await mainHtml(page));
  await context.close();
});

test('TC-R1-97-32 an advertisement that closes while the page is open', async ({
  page,
  browser,
  drives,
}) => {
  await drives.setClock(LAST_MINUTE);
  const setup = await browser.newContext({ baseURL: ORIGIN });
  const candidate = await drives.cand(await setup.newPage(), P1);
  await setup.close();
  const res = await page.goto('/');
  expect(res?.headers()['cache-control']).toBe('no-store');
  await expectLastMinute(page);

  // The open page does not change (question Q4): it has the exact time beside each time left.
  await drives.setClock(END);
  await expectLastMinute(page);
  for (const panel of await panels(page).all()) {
    await expect(tile(panel, 'Time left')).toHaveCount(1);
    await expect(panel.locator('time')).toHaveText(/^\d+\s\w+ 2024, \d+:\d\d\s[ap]m$/);
  }

  // R1-103: the link opens the advertisement, which is closed now.
  await page.locator('.rb-home-hero article').getByRole('link').click();
  await expect(page).toHaveURL(`${ORIGIN}/drives/kp_cons_2024`);
  await expect(page.locator('main .rb-home-pill')).toHaveText('Closed');
  await expect(page.locator('main .rb-home-hero-actions')).toHaveCount(0);

  // The log-in and the list of the advertisements, which does not have the drive.
  await page.goto('/drives');
  await expect(page).toHaveURL(`${ORIGIN}/log-in?returnTo=%2Fdrives`);
  await logInOnPage(page, candidate.mobile, candidate.password);
  await expect(page).toHaveURL(`${ORIGIN}/drives`);
  const list = page.locator('main');
  await expect(list.locator('article').filter({ hasText: NAMES.wbp_cons_2024 })).toHaveCount(1);
  await expect(list).not.toContainText(KP);
  const start = await page.request.post('/candidate/v1/drives/kp_cons_2024/application', {
    headers: { origin: ORIGIN },
    data: {},
  });
  expect(start.status()).toBe(409);
  expect(await start.json()).toMatchObject({ error: 'drive_not_open' });

  // Back in the history, over the log-in page and the advertisement, to the home page: a new load.
  await page.evaluate(() => {
    history.go(-3);
  });
  await page.waitForURL(`${ORIGIN}/`);
  await expect(panels(page).first().getByRole('heading')).toHaveText(NAMES.wbp_cons_2024);
  await expect(page.locator('main')).not.toContainText(KP);
});
