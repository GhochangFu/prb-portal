// The defects W7 and W8 of revamp §7 on each changed screen (R1-62): on a phone the content starts
// in the first screen; a short page has no empty band under the footer; a long page keeps its
// footer after the content; My applications keeps its content in the frame. Project `profile`
// (needs the services).
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { setDisplayCookies, V390 } from '../../helpers';
import { P1, T1, expect, NAMES, test, withRows } from '../applications/applications-world';
import { T3 } from '../drives/drives-world';
import { ORIGIN } from '../world';
import {
  ACCOUNT_OPEN,
  ACCOUNT_SESSION,
  type Box,
  boxOf,
  bottomOf,
  inFirstScreen,
  langPath,
  loaded,
  T1280,
  T390,
} from './screens-world';

const LANGS = ['en', 'bn'] as const;
type Size = '100' | '120';

/** The bottom limit of the banner at each size (bar and band in rem). */
const BANNER_MAX: Readonly<Record<Size, number>> = { '100': 72, '120': 86.4 };

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(`${ORIGIN}${path}`);
  await loaded(page);
  await expect(page.locator('h1')).toBeVisible();
}

/** A context with no cookie, for the account pages that open with no session. */
async function anonymousContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: ORIGIN });
}

function accountCard(page: Page): Locator {
  return page.locator('main .rb-account-card');
}

/** The W7 checks of TC-R1-62-25 on the open page. */
async function firstScreen(page: Page, size: Size, label: string): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  const banner = await boxOf(page.getByRole('banner'));
  expect.soft(banner.bottom, `${label} banner bottom`).toBeLessThanOrEqual(BANNER_MAX[size] + 0.5);
  expect.soft(banner.bottom, `${label} banner bottom 1/4`).toBeLessThanOrEqual(211);
  const h1 = await boxOf(page.locator('h1'));
  expect.soft(h1.bottom, `${label} h1 bottom`).toBeLessThanOrEqual(844 + 0.5);
  expect.soft(h1.top, `${label} h1 top`).toBeLessThanOrEqual(422 + 0.5);
  const first = page.locator('main .rb-account-card, main article, main .rb-dash-next').first();
  expect.soft((await boxOf(first)).top, `${label} first content top`).toBeLessThan(844);
}

/** The long-page checks of TC-R1-62-28 on the open page. */
async function longPage(page: Page, label: string): Promise<void> {
  const bottom = await bottomOf(page);
  expect(['fixed', 'sticky'], `${label} footer position`).not.toContain(bottom.position);
  expect(bottom.footerTop, `${label} footer top`).toBeGreaterThanOrEqual(bottom.mainBottom - 0.5);
  const last = page.locator('main article').last();
  const footer = await boxOf(page.locator('footer'));
  const box: Box = await boxOf(last);
  expect(box.bottom <= footer.top + 0.5 || box.top >= footer.bottom - 0.5, label).toBe(true);
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect(last, `${label} last card after the scroll`).toBeInViewport();
}

test.describe('W7 and W8 on the changed screens', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-62-25 TC-R1-97-56 W7: the content starts in the first screen on a phone', async ({
    page,
    context,
    browser,
    drives,
    apps,
  }) => {
    test.setTimeout(300_000);
    await page.setViewportSize(V390);
    await withRows(page, drives, apps, P1);
    const anonymous = await anonymousContext(browser);
    const other = await anonymous.newPage();
    await other.setViewportSize(V390);
    try {
      for (const size of ['100', '120'] as const) {
        await setDisplayCookies(context, { size }, ORIGIN);
        await setDisplayCookies(anonymous, { size }, ORIGIN);
        for (const lang of LANGS) {
          for (const path of ['/drives', '/dashboard', '/applications', ...ACCOUNT_SESSION]) {
            const label = `${langPath(path, lang)} size ${size}`;
            await open(page, langPath(path, lang));
            await firstScreen(page, size, label);
            if (path === '/drives') {
              const h2 = page.locator('main article h2').first();
              expect.soft(await inFirstScreen(page, h2), `${label} card 1 h2`).toBe(true);
            }
            if (path === '/account/change-email' || path === '/account/change-mobile') {
              const input = accountCard(page).locator('input:visible').first();
              expect.soft(await inFirstScreen(page, input), `${label} first input`).toBe(true);
            }
            if (path === '/sign-up/done' || path === '/log-out') {
              const control = accountCard(page).locator('a.rb-btn:visible, button:visible').first();
              expect.soft(await inFirstScreen(page, control), `${label} first control`).toBe(true);
            }
          }
          for (const path of ACCOUNT_OPEN) {
            const label = `${langPath(path, lang)} size ${size}`;
            await open(other, langPath(path, lang));
            await firstScreen(other, size, label);
            // Lead change of 2026-12-16: /sign-up at size 120 has a long intro above the first
            // field, so there the card (the start of the form content, revamp §6.1) must start
            // in the first screen; owner question in the PR.
            if (path === '/sign-up' && size === '120') {
              const card = await boxOf(accountCard(other));
              expect.soft(card.top, `${label} card top`).toBeLessThan(844);
            } else {
              const input = accountCard(other).locator('input:visible').first();
              expect.soft(await inFirstScreen(other, input), `${label} first input`).toBe(true);
            }
          }
        }
      }
    } finally {
      await anonymous.close();
    }
  });

  test('TC-R1-62-27 W8: no empty band under the footer on each short page', async ({
    page,
    context,
    browser,
    drives,
  }) => {
    test.setTimeout(600_000);
    // The clock T3 for the whole test (the empty list of /drives): the session is made at T3.
    await drives.setClock(T3);
    await drives.cand(page, P1);
    const anonymous = await anonymousContext(browser);
    const other = await anonymous.newPage();
    const pages: readonly { path: string; page: Page }[] = [
      ...ACCOUNT_OPEN.map((path) => ({ path, page: other })),
      ...ACCOUNT_SESSION.map((path) => ({ path, page })),
      { path: '/dashboard', page },
      { path: '/applications', page },
      { path: '/drives', page },
      { path: '/admit-cards', page },
    ];
    try {
      for (const viewport of [T1280, T390]) {
        await page.setViewportSize(viewport);
        await other.setViewportSize(viewport);
        for (const size of ['90', '100', '120'] as const) {
          await setDisplayCookies(context, { size }, ORIGIN);
          await setDisplayCookies(anonymous, { size }, ORIGIN);
          for (const lang of LANGS) {
            for (const entry of pages) {
              const path = langPath(entry.path, lang);
              const label = `${path} ${lang} ${String(viewport.width)} ${size}`;
              await test.step(label, async () => {
                await entry.page.goto(path);
                await loaded(entry.page);
                await expect(entry.page.locator('h1')).toBeVisible();
                // Lead change of 2026-12-16: /sign-up on a phone at size 120 is higher than the
                // screen, so it is a long page there: the footer ends the page after a scroll.
                const long = entry.path === '/sign-up' && viewport === T390 && size === '120';
                if (long) {
                  await entry.page.evaluate(() => {
                    window.scrollTo(0, document.documentElement.scrollHeight);
                  });
                }
                const bottom = await bottomOf(entry.page);
                expect
                  .soft(
                    Math.abs(
                      bottom.footerBottom - (long ? bottom.scrollHeight : bottom.innerHeight),
                    ),
                    `${label} footer bottom`,
                  )
                  .toBeLessThanOrEqual(0.5);
                if (!long) {
                  expect
                    .soft(bottom.scrollHeight, `${label} scrollHeight`)
                    .toBe(bottom.innerHeight);
                }
                expect.soft(bottom.inFooter, `${label} in footer`).toBe(true);
                expect
                  .soft(bottom.footerTop, `${label} footer top`)
                  .toBeGreaterThanOrEqual(bottom.mainBottom - 0.5);
              });
            }
          }
        }
      }
    } finally {
      await anonymous.close();
    }
  });

  test('TC-R1-62-28 W8: a long page keeps its footer after the content', async ({
    page,
    context,
    drives,
    apps,
  }) => {
    await page.setViewportSize(V390);
    await withRows(page, drives, apps, P1);
    for (const size of ['100', '120'] as const) {
      await setDisplayCookies(context, { size }, ORIGIN);
      for (const path of ['/drives', '/applications']) {
        await open(page, path);
        await expect(page.locator('main article')).toHaveCount(3);
        await longPage(page, `${path} size ${size}`);
      }
    }
  });

  test('TC-R1-62-24 My applications keeps its content in the frame', async ({
    page,
    drives,
    apps,
  }) => {
    await page.setViewportSize(V390);
    await withRows(page, drives, apps, P1);
    await open(page, '/applications');
    await expect(page.locator('main article h2')).toHaveText([
      NAMES.wbp_si_2024,
      NAMES.kp_cons_2024,
      NAMES.wbp_cons_2024,
    ]);
    expect((await boxOf(page.getByRole('banner'))).bottom).toBeLessThanOrEqual(72.5);
    expect(await inFirstScreen(page, page.locator('h1'))).toBe(true);
    await longPage(page, '/applications');
  });
});
