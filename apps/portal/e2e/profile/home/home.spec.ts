// The home page with the services (R1-97 Task A8): the banner, the open and the upcoming drives at
// the clocks of the test-case file, and the states of the session.
import { t, type Lang } from '@prb/ui';
import type { Page } from '@playwright/test';
import { cutTexts } from '../drives/layout-world';
import { A1 } from '../world';
import {
  C0,
  C0U,
  C1,
  C1U,
  C2,
  C3,
  expect,
  linkName,
  NAMES,
  panels,
  test,
  tile,
} from './home-world';

const PAGES: readonly (readonly [Lang, string])[] = [
  ['en', ''],
  ['bn', '/bn'],
];
const SIZES = [
  { width: 375, height: 812 },
  { width: 1366, height: 768 },
];

test('TC-R1-97-23 banner and the 4 steps', async ({ page, drives }) => {
  await drives.setClock(C1);
  for (const [lang, base] of PAGES) {
    const res = await page.goto(base === '' ? '/' : base);
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(t(lang, 'home.title'));
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(t(lang, 'home.hero.title'));
    await expect(main.getByText(t(lang, 'home.hero.lead'), { exact: true })).toBeVisible();
    for (const [key, path] of [
      ['shell.signUp', '/sign-up'],
      ['shell.logIn', '/log-in'],
    ] as const) {
      const link = main.getByRole('link', { name: t(lang, key), exact: true });
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute('href', `${base}${path}`);
    }
    await expect(main.locator('ol > li')).toHaveCount(4);
    await expect(main.locator('ol > li h3')).toHaveText([
      t(lang, 'home.steps.1.title'),
      t(lang, 'home.steps.2.title'),
      t(lang, 'home.steps.3.title'),
      t(lang, 'home.steps.4.title'),
    ]);
    // The open drives have a fee for each category (TC-R1-97-100).
    await expect(main.locator('ol > li p').last()).toHaveText(t(lang, 'home.steps.4.bodyFee'));
    const hrefs = await main
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    expect(hrefs).not.toContain(`${base}/dashboard`);
    for (const href of hrefs) {
      expect(href.startsWith(`${base}/`), href).toBe(true);
      expect(href).not.toMatch(/help|faq|how|polic/i);
    }

    // The banner has the width of the window; its text is inside the container of 1320 px.
    await page.setViewportSize({ width: 1600, height: 900 });
    const box = await page.evaluate(() => {
      const width = (selector: string): number =>
        document.querySelector(selector)?.getBoundingClientRect().width ?? 0;
      return {
        window: document.documentElement.clientWidth,
        hero: width('.rb-home-hero'),
        inner: width('.rb-home-hero > .rb-home-in'),
      };
    });
    expect(box.hero).toBe(box.window);
    expect(box.inner).toBe(1320);
  }
});

test('TC-R1-97-24 1 open drive', async ({ page, drives }) => {
  await drives.setClock(C1);
  await page.goto('/');
  await expect(panels(page)).toHaveCount(1);
  const panel = page.locator('.rb-home-hero article');
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText(NAMES.wbp_si_2024);
  await expect(panel.getByText('Open now', { exact: true })).toBeVisible();
  await expect(panel.locator('.rb-home-adv')).toHaveText('Advertisement no. SUBINSP2024');
  await expect(panel.locator('time')).toHaveText('7 April 2024, 11:59 pm');
  await expect(panel.locator('time')).toHaveAttribute('datetime', '2024-04-07T18:29:59.000Z');
  await expect(tile(panel, 'Time left')).toHaveText('1 day');
  await expect(tile(panel, 'Application fee')).toHaveText('₹20 to ₹270, by category');
  await expect(tile(panel, 'Edit window')).toHaveCount(0);
  await expect(panel.getByRole('link')).toHaveCount(1);
  await expect(panel.getByRole('link')).toHaveAttribute('href', '/drives/wbp_si_2024');
  await expect(page.getByRole('heading', { name: 'Open advertisements' })).toHaveCount(0);
});

test('TC-R1-97-25 no open drive', async ({ page, drives }) => {
  await drives.setClock(C0);
  for (const [lang, base] of PAGES) {
    await page.goto(base === '' ? '/' : base);
    const main = page.getByRole('main');
    await expect(main.getByText(t(lang, 'drives.empty'), { exact: true })).toHaveCount(1);
    await expect(page.locator('.rb-home-board')).toHaveText(t(lang, 'drives.empty'));
    await expect(panels(page)).toHaveCount(0);
    for (const key of [
      'home.open.pill',
      'home.open.timeLeft',
      'home.open.fee',
      'home.open.edit',
      'home.open.heading',
      'home.soon.heading',
    ] as const) {
      await expect(main.getByText(t(lang, key), { exact: true }), key).toHaveCount(0);
    }
    await expect(main.getByRole('heading', { level: 2 })).toHaveText([
      t(lang, 'home.steps.heading'),
      t(lang, 'home.notices.heading'),
      t(lang, 'home.ready.heading'),
    ]);
    await expect(page.locator('.rb-home-notices')).toHaveText(t(lang, 'home.notices.none'));
    await expect(main.locator('ul:empty, ol:empty, dl:empty')).toHaveCount(0);
  }
});

test('TC-R1-97-26 2 and 3 open drives', async ({ page, drives }) => {
  const cons = [NAMES.wbp_cons_2024, '5 April 2024, 11:59 pm', '₹20 to ₹170, by category'];
  const si = [NAMES.wbp_si_2024, '7 April 2024, 11:59 pm', '₹20 to ₹270, by category'];
  const kp = [NAMES.kp_cons_2024, '29 March 2024, 11:59 pm', '₹20 to ₹170, by category'];
  for (const [clock, rows] of [
    [
      C2,
      [
        [...cons, '4 days'],
        [...si, '6 days'],
      ],
    ],
    [
      C3,
      [
        [...kp, '19 days'],
        [...cons, '26 days'],
        [...si, '28 days'],
      ],
    ],
  ] as const) {
    await drives.setClock(clock);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.goto('/');
      await expect(panels(page)).toHaveCount(rows.length);
      for (const [index, [name = '', last = '', fee = '', left = '']] of rows.entries()) {
        const panel = panels(page).nth(index);
        await expect(panel.getByRole('heading')).toHaveText(name);
        await expect(panel.locator('time')).toHaveText(last);
        await expect(tile(panel, 'Time left')).toHaveText(left);
        await expect(tile(panel, 'Application fee')).toHaveText(fee);
        await expect(panel.getByRole('link')).toHaveAccessibleName(
          linkName('See the advertisement', name),
        );
      }
      await expect(page.locator('.rb-home-hero article')).toHaveCount(1);
      await expect(
        page.getByRole('region', { name: 'Open advertisements' }).getByRole('article'),
      ).toHaveCount(rows.length - 1);
      expect(
        await cutTexts(page, 'main article :is(h2, h3, p, time, a, dt, dd)'),
        `${clock} ${String(size.width)}`,
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    }
  }
});

test('TC-R1-97-27 drives that open soon', async ({ page, drives }) => {
  const soon = page.getByRole('region', { name: 'Opens soon' }).getByRole('listitem');
  const cons = [NAMES.wbp_cons_2024, 'Opens on 7 March 2024, 12:00 am'] as const;
  const si = [NAMES.wbp_si_2024, 'Opens on 9 March 2024, 6:00 am'] as const;
  const check = async (rows: readonly (readonly [string, string])[]): Promise<void> => {
    await expect(soon.getByRole('heading', { level: 3 })).toHaveText(rows.map(([name]) => name));
    await expect(soon.locator('time')).toHaveText(rows.map(([, text]) => text));
    for (const text of ['Open now', 'Time left']) await expect(soon.getByText(text)).toHaveCount(0);
  };

  await drives.setClock(C0U);
  await page.goto('/');
  await expect(page.locator('.rb-home-board')).toHaveText('No advertisement is open now.');
  await expect(panels(page)).toHaveCount(0);
  await check([[NAMES.kp_cons_2024, 'Opens on 1 March 2024, 12:00 am'], cons, si]);

  await drives.setClock(C1U);
  await page.goto('/');
  const banner = page.locator('.rb-home-hero article');
  await expect(banner.getByRole('heading')).toHaveText(NAMES.kp_cons_2024);
  await expect(banner.getByText('Open now', { exact: true })).toBeVisible();
  await expect(panels(page)).toHaveCount(1);
  await check([cons, si]);
});

/** The panels without their link (its words depend on the session), and the notices. */
async function publicParts(page: Page): Promise<string[]> {
  return page
    .locator('main article .rb-home-tiles, main article time, main .rb-home-notice')
    .evaluateAll((elements) => elements.map((element) => element.outerHTML));
}

test('TC-R1-97-37 the 4 session states', async ({ page, world, drives, home, context }) => {
  await world.seedAccount(A1);
  const actions = page.locator('.rb-home-hero-actions').getByRole('link');
  const visitor = async (label: string): Promise<string[]> => {
    const res = await page.goto('/');
    expect(res?.status(), label).toBe(200);
    await expect(actions, label).toHaveText(['Sign up', 'Log in']);
    await expect(page.locator('main a[href="/dashboard"]'), label).toHaveCount(0);
    await expect(panels(page), label).toHaveCount(1);
    return publicParts(page);
  };

  // (a) A candidate with a session.
  await drives.setClock(C1);
  await world.logIn(page, A1);
  await page.goto('/');
  await expect(actions).toHaveText(['Go to your dashboard']);
  await expect(actions).toHaveAttribute('href', '/dashboard');
  await expect(page.locator('main').getByRole('link', { name: /^(Sign up|Log in)$/ })).toHaveCount(
    0,
  );
  await expect(panels(page).getByRole('link')).toHaveAccessibleName(
    linkName('See the advertisement', NAMES.wbp_si_2024),
  );
  const parts = await publicParts(page);
  expect(parts.length).toBeGreaterThan(0);

  // (d) The account request gives 500.
  await home.withBrokenAccount(async () => {
    expect((await page.request.get('/candidate/v1/account')).status()).toBe(500);
    expect(await visitor('500')).toEqual(parts);
  });

  // (b) After the log out.
  const out = await page.request.delete('/candidate/v1/session', {
    headers: { origin: new URL(page.url()).origin },
  });
  expect(out.status()).toBeLessThan(300);
  expect(await visitor('log out')).toEqual(parts);

  // (c) The cookie of a session that ended: the log-in was 5 days before.
  await drives.setClock('2024-04-01T06:30:00.000Z');
  await world.logIn(page, A1);
  await drives.setClock(C1);
  expect((await context.cookies()).map((cookie) => cookie.name)).toContain('__Host-prb_session');
  expect((await page.request.get('/candidate/v1/account')).status()).toBe(401);
  expect(await visitor('expired')).toEqual(parts);
});
