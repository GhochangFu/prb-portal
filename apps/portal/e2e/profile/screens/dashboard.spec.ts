// The dashboard frame (R1-62, revamp §6.5, lead decision L3): /dashboard and /bn/dashboard in the
// frame with the h1, the next action and the 4 tiles (R1-97); the current menu item; no page with no
// session, no cache; the Admit cards link opens the minimal Admit cards page (owner answer OQ3 (b)
// of 2026-12-17; before: the not-found page in the frame, L2). Project
// `profile` (needs the services).
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { clickAndLoad, V1280, V390 } from '../../helpers';
import { P1, T1, clickUntil, expect, test } from '../applications/applications-world';
import { ORIGIN } from '../world';
import {
  ADMIT_EMPTY,
  DESTS,
  columnsOf,
  inFirstScreen,
  langPath,
  loaded,
  openMenu,
} from './screens-world';

const LANGS = ['en', 'bn'] as const;

function mainNav(page: Page, lang: 'en' | 'bn' = 'en'): Locator {
  return page.getByRole('navigation', { name: t(lang, 'shell.navLabel'), exact: true });
}

function destLinks(page: Page): Locator {
  return page.locator('main ul.rb-dash a');
}

/** The labels of the 4 tiles. */
function destLabels(page: Page): Locator {
  return destLinks(page).locator('.rb-dash-card-label');
}

async function open(page: Page, path: string): Promise<number | undefined> {
  const response = await page.goto(path);
  await loaded(page);
  return response?.status();
}

test.describe('the dashboard frame', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-62-17 TC-R1-97-56 /dashboard is a page in the frame', async ({ page, drives }) => {
    await drives.cand(page, P1);
    expect(await open(page, '/dashboard')).toBe(200);
    await expect(page).toHaveTitle('Dashboard – WBPRB');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Dashboard');
    const current = mainNav(page).locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText('Dashboard');
    const user = page.locator('header .rb-bar-user');
    await expect(user).toContainText('ANANYA MONDAL');
    await expect(user.locator('.rb-id')).toHaveText(/^WBPRB\d{2}R\d{7}$/);
    await expect(destLinks(page)).toHaveCount(4);
    await expect(destLabels(page)).toHaveText(DESTS.map((dest) => t('en', dest.key)));
    for (const [index, dest] of DESTS.entries()) {
      await expect(destLinks(page).nth(index)).toHaveAttribute('href', dest.path);
    }
    const main = page.locator('main');
    await expect(main).not.toContainText(t('en', 'error.notFoundTitle'));
    await expect(main.locator('article')).toHaveCount(0);
    await expect(main.locator('.rb-notice')).toHaveCount(0);
    await expect(main.locator('.rb-dash-next')).toHaveCount(1);
    await expect(main).not.toContainText(t('en', 'dashboard.lead'));
  });

  test('TC-R1-62-18 TC-R1-97-56 /bn/dashboard and the language switch', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    expect(await open(page, '/bn/dashboard')).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.locator('h1')).toHaveText('ড্যাশবোর্ড');
    await expect(destLinks(page)).toHaveCount(4);
    await expect(destLabels(page)).toHaveText(DESTS.map((dest) => t('bn', dest.key)));
    for (const [index, dest] of DESTS.entries()) {
      await expect(destLinks(page).nth(index)).toHaveAttribute('href', `/bn${dest.path}`);
    }
    await clickAndLoad(page, page.locator('header').getByRole('link', { name: 'English' }));
    await expect(page).toHaveURL(`${ORIGIN}/dashboard`);
    await loaded(page);
    await clickAndLoad(page, page.locator('header').getByRole('link', { name: 'বাংলা' }));
    await expect(page).toHaveURL(`${ORIGIN}/bn/dashboard`);
  });

  test('TC-R1-62-19 no session, another candidate, no cache', async ({ page, browser, drives }) => {
    // (a) and (b): a context with no cookie.
    const anonymous = await browser.newContext({ baseURL: ORIGIN });
    try {
      const cases: readonly (readonly [string, string])[] = [
        ['/dashboard', '/log-in?returnTo=%2Fdashboard'],
        ['/bn/dashboard', '/bn/log-in?returnTo=%2Fbn%2Fdashboard'],
        ['/drives', '/log-in?returnTo=%2Fdrives'],
        ['/applications', '/log-in?returnTo=%2Fapplications'],
      ];
      for (const [path, location] of cases) {
        const answer = await anonymous.request.get(path, { maxRedirects: 0 });
        expect(answer.status(), path).toBeGreaterThanOrEqual(300);
        expect(answer.status(), path).toBeLessThan(400);
        expect(answer.headers().location, path).toBe(location);
        const body = await answer.text();
        expect(body, path).not.toContain('ANANYA');
        expect(body, path).not.toContain('Reg. no.');
        expect(body, path).not.toMatch(/WBPRB\d{2}R\d{7}/);
      }
    } finally {
      await anonymous.close();
    }

    // (c) 2 candidates in 2 contexts.
    await drives.cand(page, P1);
    const other = await browser.newContext({ baseURL: ORIGIN });
    try {
      const page2 = await other.newPage();
      await page2.setViewportSize(V1280);
      await drives.cand(page2, { ...P1, name: 'RAHUL DAS' });
      await open(page, '/dashboard');
      await open(page2, '/dashboard');
      await expect(page.locator('header')).toContainText('ANANYA MONDAL');
      await expect(page.locator('body')).not.toContainText('RAHUL');
      await expect(page2.locator('header')).toContainText('RAHUL DAS');
      await expect(page2.locator('body')).not.toContainText('ANANYA');
    } finally {
      await other.close();
    }

    // (d) no cache.
    for (const path of ['/dashboard', '/bn/dashboard']) {
      const answer = await page.request.get(path);
      expect(answer.status(), path).toBe(200);
      expect(answer.headers()['cache-control'], path).toContain('no-store');
    }
  });

  test('TC-R1-62-20 TC-R1-97-56 each dashboard tile opens its page', async ({ page, drives }) => {
    await drives.cand(page, P1);
    for (const dest of DESTS) {
      await open(page, '/dashboard');
      await clickUntil(
        page,
        page.locator('main ul.rb-dash').getByRole('link', { name: t('en', dest.key) }),
        ORIGIN + dest.path,
      );
      if (dest.path === '/drives') await expect(page.locator('main article')).toHaveCount(3);
      if (dest.path === '/applications') {
        await expect(
          page.getByRole('heading', { level: 2, name: t('en', 'applications.empty.title') }),
        ).toBeVisible();
      }
      // Owner answer OQ3 (b) of 2026-12-17: the minimal Admit cards page of TC-R1-62-21.
      if (dest.path === '/admit-cards') {
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('en', 'nav.admit'));
        await expect(page.locator('main')).toContainText(ADMIT_EMPTY.en);
      }
      if (dest.path === '/profile') await expect(page.locator('h1')).toHaveCount(1);
      for (const name of ['Dashboard', 'My applications', 'Admit cards']) {
        await expect(
          mainNav(page).getByRole('link', { name, exact: true }),
          `${dest.path} ${name}`,
        ).toHaveCount(1);
      }
    }
  });

  test('TC-R1-62-11 TC-R1-97-56 /drives from the menu and from the dashboard', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    await open(page, '/dashboard');
    await clickUntil(
      page,
      mainNav(page).getByRole('link', { name: 'Advertisements', exact: true }),
      `${ORIGIN}/drives`,
    );
    await expect(page.locator('main article')).toHaveCount(3);
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/dashboard`);
    await loaded(page);
    // The name "Advertisements" is only in the menu: the tile has the name of its date.
    await expect(
      page.locator('main').getByRole('link', { name: 'Advertisements', exact: true }),
    ).toHaveCount(0);
    await clickUntil(
      page,
      page.locator('main').getByRole('link', { name: 'Last date to apply' }),
      `${ORIGIN}/drives`,
    );
    await expect(page.locator('main article')).toHaveCount(3);
    const current = mainNav(page).locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText('Advertisements');
    await expect(mainNav(page).getByRole('link')).toHaveText([
      'Dashboard',
      'Advertisements',
      'My applications',
      'Admit cards',
      'Profile',
    ]);
  });

  // Owner answer OQ3 (b) of 2026-12-17: the minimal page replaces the not-found page (old -> new
  // in the table "Changes by the lead agent" of the test-case file).
  test('TC-R1-62-21 Admit cards: a page in the frame with no technical detail', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    for (const viewport of [V1280, V390]) {
      await page.setViewportSize(viewport);
      for (const lang of LANGS) {
        const label = `${lang} ${String(viewport.width)} px`;
        expect(await open(page, langPath('/admit-cards', lang)), label).toBe(200);
        await expect(page.getByRole('banner'), label).toHaveCount(1);
        if (viewport === V390) await openMenu(page, t(lang, 'shell.menu'));
        await expect(page.getByRole('banner'), label).toContainText('ANANYA MONDAL');
        await expect(page.locator('h1'), label).toHaveCount(1);
        await expect(page.locator('main h1'), label).toHaveText(t(lang, 'nav.admit'));
        await expect(page.locator('main'), label).toContainText(ADMIT_EMPTY[lang]);
        await expect(page.locator('main'), label).not.toContainText(t(lang, 'error.notFoundTitle'));
        await expect(page.getByRole('contentinfo'), label).toHaveCount(1);
        const main = (await page.locator('main').textContent()) ?? '';
        expect(main, label).not.toContain('ANANYA');
        expect(main, label).not.toMatch(/WBPRB\d{2}R\d{7}/);
        const text = await page.evaluate(() => document.body.innerText);
        for (const word of ['404', 'Not Found', 'stack', 'NEXT_']) {
          expect(text, `${label} ${word}`).not.toContain(word);
        }
      }
    }
  });

  test('TC-R1-62-22 TC-R1-97-56 dashboard on a phone', async ({ page, drives }) => {
    await drives.cand(page, P1);
    await page.setViewportSize(V390);
    for (const lang of LANGS) {
      await open(page, langPath('/dashboard', lang));
      expect(await columnsOf(page.locator('main ul.rb-dash')), lang).toBe(1);
      await expect(destLinks(page)).toHaveCount(4);
      for (const index of [0, 1, 2, 3]) {
        const box = await destLinks(page).nth(index).boundingBox();
        expect(box?.width ?? 0, `${lang} link ${String(index + 1)} width`).toBeGreaterThanOrEqual(
          44,
        );
        expect(box?.height ?? 0, `${lang} link ${String(index + 1)} height`).toBeGreaterThanOrEqual(
          44,
        );
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), lang).toBe(390);
      await openMenu(page, t(lang, 'shell.menu'));
      const current = mainNav(page, lang).locator('[aria-current="page"]');
      await expect(current).toBeVisible();
      await expect(current).toHaveText(t(lang, 'nav.dashboard'));
    }
  });

  test('TC-R1-62-26 W7: the menu is closed after a navigation', async ({ page, drives }) => {
    await drives.cand(page, P1);
    await page.setViewportSize(V390);
    await open(page, '/dashboard');
    await openMenu(page);
    await mainNav(page).getByRole('link', { name: 'Advertisements', exact: true }).click();
    await expect(page).toHaveURL(`${ORIGIN}/drives`);
    await loaded(page);
    await expect(
      page.locator('header').getByRole('button', { name: 'Menu', exact: true }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(mainNav(page).getByRole('link', { name: 'Dashboard', exact: true })).toBeHidden();
    expect(await inFirstScreen(page, page.locator('main article h2').first())).toBe(true);
  });
});
