// The page Messages in the browser (R1-114, owner decision D2 of 2026-12-23): the 3 searches, the
// live code, a message as text, the places that must have no search text, and the access.
import type { Page } from '@playwright/test';
import { NO_ACCESS, press, urlsOf } from './contact-world';
import { expect, test } from './fixtures';
import { fillSearch, resultsHeading, search, signedIn } from './helpdesk-pages';
import {
  APPLICATION_NO,
  EMAIL,
  ENDED,
  ENDED_TEXT,
  LIVE,
  LIVE_CODE,
  MAIL,
  MAIL_SUBJECT,
  MAIL_TEXT,
  messageWorld,
  MOBILE,
} from './message-world';
import { navLinks } from './pages';
import { E2E_ORIGIN } from './ports';

const ROUTE = `${E2E_ORIGIN}/messages/search`;

test.beforeEach(async ({ world }) => {
  await messageWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await messageWorld(world).reset();
});

const rows = (page: Page) => page.getByRole('main').locator('tbody tr');

// The bodies of the answers of the search.
function answersOf(page: Page): Promise<string>[] {
  const bodies: Promise<string>[] = [];
  page.on('response', (res) => {
    if (res.url() === ROUTE) bodies.push(res.text());
  });
  return bodies;
}

test('TC-R1-114-37 a PRB admin searches by the 3 values, and a live code stays hidden', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const messages = messageWorld(world);
  await messages.candidate();
  await messages.save(LIVE, ENDED, MAIL);
  const page = await signedIn(browser, world, 'PA1');
  try {
    const bodies = answersOf(page);
    const link = navLinks(page).filter({ hasText: 'Messages' });
    await expect(async () => {
      if (new URL(page.url()).pathname !== '/messages') await link.click();
      await expect(page).toHaveURL(/\/messages$/, { timeout: 1000 });
    }).toPass();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Messages');

    await search(page, 'Mobile number', MOBILE);
    await expect(resultsHeading(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toContainText('The text shows from 28 Dec 2026, 12:06:00 IST');
    await expect(rows(page).nth(1)).toContainText(ENDED_TEXT);
    await expect(page.locator('body')).not.toContainText(LIVE_CODE);

    await search(page, 'E-mail address', EMAIL);
    await expect(rows(page)).toHaveCount(1);
    await expect(resultsHeading(page)).toBeFocused();
    await expect(rows(page).first()).toContainText(MAIL_SUBJECT);

    await search(page, 'Application number', APPLICATION_NO);
    await expect(rows(page)).toHaveCount(3);
    await expect(resultsHeading(page)).toBeFocused();
    await expect(rows(page).nth(1).locator('.message-text').last()).toHaveText(MAIL_TEXT);
    await expect(page.locator('body')).not.toContainText(LIVE_CODE);

    expect(bodies).toHaveLength(3);
    for (const body of await Promise.all(bodies)) expect(body).not.toContain(LIVE_CODE);
    expect(await world.auditEvents('message.search')).toHaveLength(3);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-114-34 (form) a form with an error sends no request', async ({ browser, world }) => {
  test.setTimeout(90_000);
  const page = await signedIn(browser, world, 'PA1');
  try {
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.url() === ROUTE) sent.push(request.method());
    });
    await page.goto('/messages');
    await press(page, 'Search');
    await expect(page.locator('.rb-errsum')).toBeFocused();
    await fillSearch(page, 'Mobile number', '98765');
    await press(page, 'Search');
    await expect(page.locator('#message-value-error')).toBeVisible();
    await expect(page.locator('.rb-errsum')).toBeFocused();
    expect(sent).toEqual([]);
    // The same form with a right value: 1 request.
    await search(page, 'Mobile number', MOBILE);
    expect(sent).toEqual(['POST']);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-114-38 a message is text, and the search text is in no other place', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const attack = "<script>document.title='x'</script>";
  const messages = messageWorld(world);
  await messages.save({
    channel: 'sms',
    template: 'application_complete_sms_en',
    seconds: -600,
    text: attack,
  });
  const page = await signedIn(browser, world, 'PA1');
  try {
    const urls = urlsOf(page);
    const bodies = answersOf(page);
    await page.goto('/messages');
    const title = await page.title();
    await fillSearch(page, 'Mobile number', MOBILE);
    const button = page.getByRole('main').getByRole('button', { name: 'Search', exact: true });
    await expect(button).toBeEnabled();
    await button.dblclick();
    await expect(resultsHeading(page)).toBeFocused();
    await expect(rows(page).first()).toContainText(attack);
    expect(await page.title()).toBe(title);
    expect(bodies).toHaveLength(1);
    expect(await world.auditEvents('message.search')).toHaveLength(1);

    const places = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        history.state,
        document.cookie,
        Object.entries(localStorage),
        Object.entries(sessionStorage),
      ]),
    );
    const cookies = JSON.stringify(await page.context().cookies());
    const logs = [
      ...(await world.consoleLog()),
      ...(await world.mLog()).map((line) => JSON.stringify(line)),
    ].join('\n');
    const text = [places, cookies, logs, ...urls.requests, ...urls.pages].join('\n');
    expect(text).not.toContain(MOBILE);
    expect(text).not.toContain('document.title');

    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Search text', exact: true })).toHaveValue('');
    await expect(resultsHeading(page)).toHaveCount(0);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-114-39 the page follows the permission and the session', async ({
  browser,
  page: visitor,
  world,
}) => {
  test.setTimeout(150_000);
  await messageWorld(world).save(ENDED);
  const pu1 = await signedIn(browser, world, 'PU1');
  const pu8 = await signedIn(browser, world, 'PU8');
  const pa1 = await signedIn(browser, world, 'PA1');
  try {
    await expect(navLinks(pu1)).toHaveText(['Helpdesk search']);
    expect((await pu1.goto('/messages'))?.status()).toBe(403);
    await expect(pu1.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);

    await expect(navLinks(pu8)).toHaveText(['Messages']);
    await pu8.goto('/messages');
    await search(pu8, 'Mobile number', MOBILE);
    await expect(rows(pu8)).toHaveCount(1);

    await pa1.goto('/messages');
    await fillSearch(pa1, 'Mobile number', MOBILE);
    const ended = await pa1.request.delete('/admin/v1/session', {
      headers: { origin: E2E_ORIGIN },
    });
    expect(ended.status()).toBe(204);
    // The page leaves at once: only the status can be read (its body: TC-R1-114-33).
    const answer = pa1.waitForResponse(ROUTE);
    await press(pa1, 'Search');
    expect((await answer).status()).toBe(401);
    await expect(pa1).toHaveURL(/\/sign-in/);
    await expect(pa1.locator('body')).not.toContainText('Dear User');

    await visitor.goto('/messages');
    await expect(visitor).toHaveURL(/\/sign-in/);
    expect(await world.auditEvents('message.search')).toHaveLength(1);
  } finally {
    for (const page of [pu1, pu8, pa1]) await page.context().close();
  }
});
