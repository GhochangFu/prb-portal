// The refresh of the dashboard (R1-24 Task 10): the button "Refresh", the automatic refresh each
// 60 s while the page is visible, and the error state.
import { calculatedText } from '../../lib/dashboard-view';
import { TEXT } from '../../lib/messages';
import {
  collectStatisticsRequests,
  EXTRA_KPSI26,
  figureOf,
  isStatisticsRequest,
  setVisibility,
  STATISTICS_PATH,
} from './dashboard-pages';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';

const UPDATED = /^Figures updated at \d{2}:\d{2} IST\.$/;

test('TC-R1-24-62 a double click on "Refresh" sends 1 request and shows the new figures', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  await page.goto('/dashboard?drive=kpsi26');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await expect(refresh).toBeVisible();
  const live = page.locator('main [aria-live="polite"]');
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText('');

  const calculatedAt = new Date().toISOString();
  await world.setStatistics('kpsi26', EXTRA_KPSI26, { calculatedAt, applications: 170, groups: 5 });
  const requests = collectStatisticsRequests(page);
  const navigations: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest()) navigations.push(request.url());
  });
  // The answer waits until the test has seen the busy button.
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => STATISTICS_PATH.test(url.pathname),
    async (route) => {
      await gate;
      await route.continue();
    },
  );

  await refresh.dblclick();
  await expect(refresh).toHaveAttribute('aria-busy', 'true');
  release();
  await expect.poll(() => figureOf(page, 'Applications')).toBe('170');
  await expect(refresh).not.toHaveAttribute('aria-busy', 'true');
  expect(requests).toHaveLength(1);
  expect(requests[0]?.headers()['x-prb-background']).toBeUndefined();
  await expect(page.locator('main')).toContainText(calculatedText(calculatedAt));
  await expect(live).toHaveText(UPDATED);
  // The visible time text is outside the live region.
  const time = page.locator('#figures-updated');
  await expect(time).toHaveText(UPDATED);
  expect(await time.evaluate((element) => element.closest('[aria-live]'))).toBeNull();
  await expect(refresh).toBeFocused();
  expect(navigations).toEqual([]);
});

test('TC-R1-24-64 the automatic refresh runs each 60 s, only while the page is visible, and is not announced', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  // The clock of the page stands still from the load: only runFor moves it.
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1_000);
  await page.goto('/dashboard?drive=kpsi26');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
  const requests = collectStatisticsRequests(page);
  const live = page.locator('main [aria-live="polite"]');
  const time = page.locator('#figures-updated');
  await expect(time).toHaveCount(0);

  // (a) 0 requests after 59 s, 1 after 60 s, with the background header.
  await page.clock.runFor(59_000);
  expect(requests).toHaveLength(0);
  const answer = page.waitForResponse((res) => isStatisticsRequest(res.request()));
  await page.clock.runFor(1_000);
  expect((await answer).status()).toBe(200);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.headers()['x-prb-background']).toBe('1');
  expect(new URL(requests[0]?.url() ?? '').toString()).toBe(
    `${E2E_ORIGIN}/admin/v1/dashboard/drives/kpsi26/statistics`,
  );
  // The automatic refresh changes the visible time text, and the live region says nothing: a
  // screen reader does not hear the page each minute.
  await expect(time).toHaveText(UPDATED);
  expect(await time.evaluate((element) => element.closest('[aria-live]'))).toBeNull();
  await expect(live).toHaveText('');

  // (b) No request while the page is hidden.
  await setVisibility(page, 'hidden');
  await page.clock.runFor(120_000);
  expect(requests).toHaveLength(1);

  // (c) 1 request at once when the page is visible again.
  const again = page.waitForResponse((res) => isStatisticsRequest(res.request()));
  await setVisibility(page, 'visible');
  expect((await again).status()).toBe(200);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.headers()['x-prb-background']).toBe('1');
  await expect(time).toHaveText(UPDATED);
  await expect(live).toHaveText('');
});

test('TC-R1-24-58 an error of the statistics shows the error notice, and "Refresh" repairs it', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  await world.revokeStatisticsRead();

  await page.goto('/dashboard?drive=kpsi26');
  const danger = page.locator('main .rb-notice-danger');
  await expect(danger).toHaveText(TEXT.figuresError);
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await expect(refresh).toBeVisible();
  await expect(page.locator('main dl')).toHaveCount(0);
  const text = await page.locator('body').innerText();
  for (const detail of ['select ', 'SELECT ', '   at ', 'internal_error', 'permission denied']) {
    expect(text.includes(detail), detail).toBe(false);
  }
  const html = await page.content();
  for (const detail of ['   at ', 'internal_error', 'permission denied']) {
    expect(html.includes(detail), detail).toBe(false);
  }

  // The navigation and the select still work.
  const nav = page.getByRole('navigation', { name: 'Console' });
  await expect(nav.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard');
  const select = page.getByRole('combobox', { name: 'Drive', exact: true });
  await select.selectOption('wbpc26');
  await page.waitForURL(`${E2E_ORIGIN}/dashboard?drive=wbpc26`);
  await expect(danger).toHaveText(TEXT.figuresError);
  await select.selectOption('kpsi26');
  await page.waitForURL(`${E2E_ORIGIN}/dashboard?drive=kpsi26`);
  await expect(danger).toHaveText(TEXT.figuresError);

  await world.grantStatisticsRead();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect.poll(() => figureOf(page, 'Applications')).toBe('165');
  await expect(danger).toHaveCount(0);
});

test('TC-R1-24-59 (refresh) the old-figures notice shows when the automatic refresh keeps failing', async ({
  page,
  world,
}) => {
  await world.seedST();
  const start = Date.now();
  // The figures of kpsi26 are new at the load: no old-figures notice.
  await world.setStatistics('kpsi26', [], {
    calculatedAt: new Date(start).toISOString(),
    applications: 165,
    groups: 4,
  });
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1_000);
  await page.goto('/dashboard?drive=kpsi26');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
  const old = page.getByText(/The calculation has not run since then\./);
  await expect(old).toHaveCount(0);

  // Each automatic refresh now fails (500). After 6 minutes the figures are older than 300 s.
  await world.revokeStatisticsRead();
  for (let minute = 0; minute < 6; minute += 1) {
    const answer = page.waitForResponse((res) => isStatisticsRequest(res.request()));
    await page.clock.runFor(60_000);
    expect((await answer).status()).toBe(500);
  }
  await expect(old).toBeVisible();
  await expect.poll(() => figureOf(page, 'Applications')).toBe('165');
  await world.grantStatisticsRead();
});

test('TC-R1-24-64 (refresh) the next automatic refresh comes 60 s after a click on "Refresh"', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1_000);
  await page.goto('/dashboard?drive=kpsi26');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await expect(refresh).toBeVisible();
  const requests = collectStatisticsRequests(page);

  // A click 40 s after the load.
  await page.clock.runFor(40_000);
  const clicked = page.waitForResponse((res) => isStatisticsRequest(res.request()));
  await refresh.click();
  expect((await clicked).status()).toBe(200);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.headers()['x-prb-background']).toBeUndefined();

  // 60 s after the load (20 s after the click): no automatic refresh.
  await page.clock.runFor(59_000);
  expect(requests).toHaveLength(1);
  // 60 s after the click: the automatic refresh.
  const answer = page.waitForResponse((res) => isStatisticsRequest(res.request()));
  await page.clock.runFor(1_000);
  expect((await answer).status()).toBe(200);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.headers()['x-prb-background']).toBe('1');
});
