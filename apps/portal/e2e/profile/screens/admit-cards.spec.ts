// The minimal Admit cards page (R1-62, owner answer OQ3 (b) of 2026-12-17): /admit-cards and
// /bn/admit-cards in the frame of the dashboard with the h1 and 1 empty line; no page with no
// session, the title, the current menu item, no cache, axe in each theme and no API request from
// the page. Project `profile` (needs the services).
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { axeViolations, clickAndLoad, setDisplayCookies, THEMES, V1280, V390 } from '../../helpers';
import { P1, T1, clickUntil, expect, test } from '../applications/applications-world';
import { ORIGIN } from '../world';
import { ADMIT_EMPTY, langPath, loaded, openMenu } from './screens-world';

const LANGS = ['en', 'bn'] as const;

/** The prefix of each request of the candidate API (e2e/profile/proxy.ts). */
const API_PREFIX = '/candidate/v1/';

function mainNav(page: Page, lang: 'en' | 'bn' = 'en'): Locator {
  return page.getByRole('navigation', { name: t(lang, 'shell.navLabel'), exact: true });
}

async function open(page: Page, path: string): Promise<number | undefined> {
  const response = await page.goto(path);
  await loaded(page);
  return response?.status();
}

test.describe('the Admit cards page', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-62-40 no session goes to the log-in page with the return path', async ({
    browser,
  }) => {
    const anonymous = await browser.newContext({ baseURL: ORIGIN });
    try {
      const cases: readonly (readonly [string, string])[] = [
        ['/admit-cards', '/log-in?returnTo=%2Fadmit-cards'],
        ['/bn/admit-cards', '/bn/log-in?returnTo=%2Fbn%2Fadmit-cards'],
      ];
      for (const [path, location] of cases) {
        const answer = await anonymous.request.get(path, { maxRedirects: 0 });
        expect(answer.status(), path).toBeGreaterThanOrEqual(300);
        expect(answer.status(), path).toBeLessThan(400);
        expect(answer.headers().location, path).toBe(location);
        const body = await answer.text();
        expect(body, path).not.toContain(ADMIT_EMPTY.en);
        expect(body, path).not.toContain(ADMIT_EMPTY.bn);
      }
      // In the browser, the log-in page opens with the return path.
      const other = await anonymous.newPage();
      await other.goto('/bn/admit-cards');
      await expect(other).toHaveURL(`${ORIGIN}/bn/log-in?returnTo=%2Fbn%2Fadmit-cards`);
    } finally {
      await anonymous.close();
    }
  });

  test('TC-R1-62-41 the page in English and Bengali, and the language switch', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    for (const lang of LANGS) {
      expect(await open(page, langPath('/admit-cards', lang)), lang).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('main h1')).toHaveText(t(lang, 'nav.admit'));
      await expect(page.locator('main p')).toHaveText([ADMIT_EMPTY[lang]]);
    }
    await clickAndLoad(page, page.locator('header').getByRole('link', { name: 'English' }));
    await expect(page).toHaveURL(`${ORIGIN}/admit-cards`);
    await loaded(page);
    await expect(page.locator('main h1')).toHaveText('Admit cards');
    await clickAndLoad(page, page.locator('header').getByRole('link', { name: 'বাংলা' }));
    await expect(page).toHaveURL(`${ORIGIN}/bn/admit-cards`);
    await expect(page.locator('main h1')).toHaveText(t('bn', 'nav.admit'));
  });

  test('TC-R1-62-42 the title of the page', async ({ page, drives }) => {
    await drives.cand(page, P1);
    await open(page, '/admit-cards');
    await expect(page).toHaveTitle('Admit cards – WBPRB');
    await open(page, '/bn/admit-cards');
    await expect(page).toHaveTitle(`${t('bn', 'nav.admit')} – WBPRB`);
  });

  test('TC-R1-62-43 the current menu item is Admit cards', async ({ page, drives }) => {
    await drives.cand(page, P1);
    for (const viewport of [V1280, V390]) {
      await page.setViewportSize(viewport);
      for (const lang of LANGS) {
        const label = `${lang} ${String(viewport.width)} px`;
        await open(page, langPath('/admit-cards', lang));
        if (viewport === V390) await openMenu(page, t(lang, 'shell.menu'));
        const current = mainNav(page, lang).locator('[aria-current="page"]');
        await expect(current, label).toHaveCount(1);
        await expect(current, label).toHaveText(t(lang, 'nav.admit'));
      }
    }
    // From the menu of the dashboard.
    await page.setViewportSize(V1280);
    await open(page, '/dashboard');
    await clickUntil(
      page,
      mainNav(page).getByRole('link', { name: 'Admit cards', exact: true }),
      `${ORIGIN}/admit-cards`,
    );
    await loaded(page);
    await expect(mainNav(page).locator('[aria-current="page"]')).toHaveText('Admit cards');
  });

  test('TC-R1-62-44 no cache: Cache-Control no-store in each language', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    for (const path of ['/admit-cards', '/bn/admit-cards']) {
      const answer = await page.request.get(path);
      expect(answer.status(), path).toBe(200);
      expect(answer.headers()['cache-control'], path).toContain('no-store');
    }
  });

  test('TC-R1-62-45 axe in Standard, Dark and High contrast', async ({ page, context, drives }) => {
    test.setTimeout(180_000);
    await drives.cand(page, P1);
    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
      for (const viewport of [V1280, V390]) {
        await page.setViewportSize(viewport);
        for (const lang of LANGS) {
          const label = `${langPath('/admit-cards', lang)} ${theme} ${String(viewport.width)}`;
          await open(page, langPath('/admit-cards', lang));
          await expect(page.locator('main h1')).toHaveText(t(lang, 'nav.admit'));
          if (viewport === V390) await openMenu(page, t(lang, 'shell.menu'));
          expect.soft(await axeViolations(page), label).toEqual([]);
        }
      }
    }
  });

  test('TC-R1-62-46 the page makes no API request', async ({ page, drives }) => {
    await drives.cand(page, P1);
    const urls: string[] = [];
    const kinds: string[] = [];
    page.on('request', (request) => {
      urls.push(request.url());
      kinds.push(request.resourceType());
    });
    for (const lang of LANGS) {
      await open(page, langPath('/admit-cards', lang));
      await expect(page.locator('main p')).toHaveText([ADMIT_EMPTY[lang]]);
    }
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      if (url.startsWith('data:') || url.startsWith('blob:')) continue;
      const parsed = new URL(url);
      expect.soft(parsed.origin, url).toBe(ORIGIN);
      expect.soft(parsed.pathname.startsWith(API_PREFIX), url).toBe(false);
    }
    expect(kinds.filter((kind) => kind === 'fetch' || kind === 'xhr')).toEqual([]);
  });
});
