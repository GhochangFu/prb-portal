// Accessibility of the changed screens (R1-62): axe in each theme, 320 px with A+, the keyboard
// order and the focus, the target sizes, 1 h1 and the title of each page, and no candidate value in
// a log or in a request to another host. Project `profile` (needs the services).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pageTitle, t } from '@prb/ui';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import bnAccount from '../../../i18n/account.bn.json' with { type: 'json' };
import enAccount from '../../../i18n/account.en.json' with { type: 'json' };
import {
  axeViolations,
  backgroundOf,
  setDisplayCookies,
  THEMES,
  V1280,
  V320,
  V390,
} from '../../helpers';
import { PORTAL_LOG } from '../../portal-server';
import { P1, T1, expect, test } from '../applications/applications-world';
import { P2, P3, T2, T3, type CandValues, type Drives } from '../drives/drives-world';
import { readState } from '../state';
import { ORIGIN } from '../world';
import {
  ACCOUNT_OPEN,
  ACCOUNT_SESSION,
  DESTS,
  boxOf,
  cutTexts,
  langPath,
  loaded,
  openMenu,
  smallTargets,
} from './screens-world';

const LANGS = ['en', 'bn'] as const;
type Lang = (typeof LANGS)[number];

const P1I: CandValues = { ...P1, sections: ['personal'] };

const ACCOUNT_TEXT = { en: enAccount, bn: bnAccount } as const;

/** A drive page of TC-R1-62-32: the account values and the clock. */
interface Account {
  name: string;
  values: CandValues;
  clock: string;
  paths: readonly string[];
}

/** The pages of TC-R1-62-32 by account (P1 at T1 also opens the dashboard and Admit cards). */
const A11Y_ACCOUNTS: readonly Account[] = [
  { name: 'DRIVES', values: P1, clock: T1, paths: ['/drives', '/dashboard', '/admit-cards'] },
  { name: 'DRIVES2', values: P2, clock: T1, paths: ['/drives'] },
  { name: 'DRIVES_I', values: P1I, clock: T1, paths: ['/drives'] },
  { name: 'DRIVES_EMPTY', values: P1, clock: T3, paths: ['/drives'] },
];

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(`${ORIGIN}${path}`);
  await loaded(page);
  await expect(page.locator('h1')).toBeVisible();
}

/** A new account at the clock (the session is made at that time). */
async function account(page: Page, drives: Drives, who: Account): Promise<void> {
  await drives.setClock(who.clock);
  await drives.cand(page, who.values);
}

async function anonymousContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: ORIGIN });
}

/** The heading levels of main in DOM order. */
async function headingLevels(page: Page): Promise<number[]> {
  return page
    .locator('main')
    .evaluate((root) =>
      Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) => Number(h.tagName[1])),
    );
}

/** No heading level goes up by more than 1 (and the first is the h1). */
function noSkip(levels: readonly number[]): boolean {
  return levels.every((level, index) => level <= (index === 0 ? 1 : (levels[index - 1] ?? 0) + 1));
}

/** The landmarks and headings of TC-R1-62-32 and TC-R1-62-36. */
async function structure(page: Page, label: string): Promise<void> {
  await expect.soft(page.locator('h1'), label).toHaveCount(1);
  await expect.soft(page.locator('main h1'), label).toHaveCount(1);
  await expect.soft(page.locator('main#main'), label).toHaveCount(1);
  await expect.soft(page.getByRole('banner'), label).toHaveCount(1);
  await expect.soft(page.getByRole('contentinfo'), label).toHaveCount(1);
  const levels = await headingLevels(page);
  expect.soft(noSkip(levels), `${label} levels ${levels.join(' ')}`).toBe(true);
}

/** The contrast of the text of each badge of main to its ground (≥ 4.5, ≥ 7 in contrast). */
async function badgeContrast(page: Page, theme: string, label: string): Promise<void> {
  const least = theme === 'contrast' ? 7 : 4.5;
  const badges = page.locator('main .rb-badge');
  const count = await badges.count();
  expect(count, `${label} badges`).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const badge = badges.nth(index);
    const color = await badge.evaluate((element) => getComputedStyle(element).color);
    const ground = await badge.evaluate(backgroundOf);
    const text = (await badge.textContent()) ?? '';
    expect
      .soft(contrastRatio(color, ground), `${label} ${text} ${color} on ${ground}`)
      .toBeGreaterThanOrEqual(least);
  }
}

test.describe('accessibility of the changed screens', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-62-32 axe in Standard, Dark and High contrast', async ({ page, context, drives }) => {
    test.setTimeout(600_000);
    for (const who of A11Y_ACCOUNTS) {
      await account(page, drives, who);
      for (const theme of THEMES) {
        await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
        for (const lang of LANGS) {
          for (const viewport of [V1280, V390]) {
            await page.setViewportSize(viewport);
            for (const path of who.paths) {
              const label = `${who.name} ${langPath(path, lang)} ${theme} ${String(viewport.width)}`;
              await page.goto(langPath(path, lang));
              await loaded(page);
              await expect(page.locator('h1')).toBeVisible();
              if (viewport === V390) await openMenu(page, t(lang, 'shell.menu'));
              expect.soft(await axeViolations(page), label).toEqual([]);
              await structure(page, label);
              if (path === '/drives' && who.name !== 'DRIVES_EMPTY') {
                await badgeContrast(page, theme, label);
              }
            }
          }
        }
      }
    }
    // A 4th account whose result is unknown on the first card: P3 at T2.
    await account(page, drives, { name: 'P3', values: P3, clock: T2, paths: ['/drives'] });
    await page.setViewportSize(V1280);
    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
      await open(page, '/drives');
      await expect(page.locator('main article').first().locator('.rb-badge-info')).toHaveCount(1);
      await badgeContrast(page, theme, `P3 T2 ${theme}`);
    }
  });

  test('TC-R1-62-33 320 px with A+: no content lost', async ({ page, context, drives }) => {
    test.setTimeout(180_000);
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    await page.setViewportSize(V320);
    for (const who of [
      { values: P1, paths: ['/drives', '/dashboard', '/admit-cards'] },
      { values: P2, paths: ['/drives'] },
    ]) {
      await drives.cand(page, who.values);
      for (const lang of LANGS) {
        for (const path of who.paths) {
          const label = `${who.values.category} ${langPath(path, lang)}`;
          await open(page, langPath(path, lang));
          expect.soft(await page.evaluate(findReflowProblems, 320), `${label} closed`).toEqual([]);
          expect
            .soft(await page.evaluate(() => document.documentElement.scrollWidth), label)
            .toBe(320);
          expect
            .soft(
              await cutTexts(
                page,
                'h1, h2, .rb-badge, .rb-id, article a, .rb-dash-card, .rb-deadline',
              ),
              `${label} cut`,
            )
            .toEqual([]);
          if (path === '/drives') {
            const card = page.locator('main article').first();
            const id = card.locator('.rb-id');
            await expect(id).toHaveText('KPCONSLADYCONS24');
            expect
              .soft((await boxOf(id)).right, `${label} number right`)
              .toBeLessThanOrEqual((await boxOf(card)).right + 0.5);
          }
          await openMenu(page, t(lang, 'shell.menu'));
          expect.soft(await page.evaluate(findReflowProblems, 320), `${label} open`).toEqual([]);
          expect
            .soft(await page.evaluate(() => document.documentElement.scrollWidth), `${label} open`)
            .toBe(320);
        }
      }
    }
  });

  test('TC-R1-62-34 TC-R1-97-56 keyboard order and focus', async ({ page, browser, drives }) => {
    test.setTimeout(120_000);

    interface Stop {
      text: string;
      card: number;
      outlineWidth: string;
      outlineStyle: string;
      width: number;
      height: number;
    }

    /** Skip link, Enter, then Tab until the focus leaves main (40 times at most). */
    async function stopsOf(target: Page): Promise<Stop[]> {
      await target.locator('a.rb-skip').focus();
      await target.keyboard.press('Enter');
      await expect
        .poll(() => target.evaluate(() => document.activeElement?.closest('main#main') != null))
        .toBe(true);
      const stops: Stop[] = [];
      for (let index = 0; index < 40; index += 1) {
        await target.keyboard.press('Tab');
        const stop = await target.evaluate(() => {
          const element = document.activeElement as HTMLElement | null;
          if (element === null || element.closest('main') === null) return null;
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          const cards = Array.from(document.querySelectorAll('main article'));
          const article = element.closest('main article');
          const input = element as HTMLInputElement;
          // The label of a field without the mark * of a required field.
          const label = (input.labels?.[0]?.textContent ?? '').replace(/\*\s*$/, '');
          return {
            text: (label === '' ? element.textContent : label).trim(),
            card: article === null ? -1 : cards.indexOf(article),
            outlineWidth: style.outlineWidth,
            outlineStyle: style.outlineStyle,
            width: box.width,
            height: box.height,
          };
        });
        if (stop === null) break;
        stops.push(stop);
      }
      return stops;
    }

    function visibleFocus(stops: readonly Stop[], label: string): void {
      expect(stops.length, label).toBeGreaterThan(0);
      for (const stop of stops) {
        const name = `${label} ${stop.text}`;
        expect.soft(stop.outlineWidth, name).toBe('3px');
        expect.soft(stop.outlineStyle, name).toBe('solid');
        expect.soft(stop.width, name).toBeGreaterThan(0);
        expect.soft(stop.height, name).toBeGreaterThan(0);
      }
    }

    function cardOrder(stops: readonly Stop[], label: string): void {
      const inCards = stops.filter((stop) => stop.card >= 0);
      expect(
        inCards.map((stop) => stop.card),
        label,
      ).toEqual([...inCards.map((stop) => stop.card)].sort((a, b) => a - b));
      for (const index of [0, 1, 2]) {
        const own = inCards.filter((stop) => stop.card === index);
        expect(own.at(-1)?.text ?? '', `${label} card ${String(index + 1)}`).toMatch(
          /^Start application/,
        );
      }
    }

    await drives.cand(page, P1);
    // (a) the dashboard at 1280 px.
    await page.setViewportSize(V1280);
    await open(page, '/dashboard');
    const dash = await stopsOf(page);
    // The next action, the 4 tiles, then the link of the list (R1-97).
    expect(dash.map((stop) => stop.text)).toEqual([
      t('en', 'applications.empty.action'),
      ...DESTS.map((dest): unknown => expect.stringContaining(`${t('en', dest.key)} `)),
      `${t('en', 'dashboard.apps.seeAll')}: ${t('en', 'nav.applications')}`,
    ]);
    visibleFocus(dash, '(a)');
    // (b) and (c) the drive list at 1280 px and at 390 px.
    for (const [name, viewport] of [
      ['(b)', V1280],
      ['(c)', V390],
    ] as const) {
      await page.setViewportSize(viewport);
      await open(page, '/drives');
      const stops = await stopsOf(page);
      cardOrder(stops, name);
      visibleFocus(stops, name);
    }
    // (d) the log-in page with no session.
    const anonymous = await anonymousContext(browser);
    try {
      const other = await anonymous.newPage();
      await other.setViewportSize(V1280);
      await open(other, '/log-in');
      const stops = await stopsOf(other);
      expect(stops.slice(0, 6).map((stop) => stop.text)).toEqual([
        'Sign up',
        'Mobile number or registration number',
        'Password',
        // R1-96: the show-password button is directly after its box.
        'Show password',
        'Log in',
        'Forgot your password?',
      ]);
      visibleFocus(stops, '(d)');
    } finally {
      await anonymous.close();
    }
  });

  test('TC-R1-62-35 touch targets on a phone, click targets on a desktop', async ({
    page,
    browser,
    drives,
  }) => {
    test.setTimeout(180_000);

    async function targets(target: Page, path: string, label: string): Promise<void> {
      await target.setViewportSize(V1280);
      await open(target, path);
      expect.soft(await smallTargets(target, 24), `${label} 1280`).toEqual([]);
      await target.setViewportSize(V390);
      await open(target, path);
      expect.soft(await smallTargets(target, 44), `${label} 390`).toEqual([]);
      const low = await target.evaluate(() =>
        Array.from(
          document.querySelectorAll<HTMLInputElement>(
            'main input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])',
          ),
        )
          .filter((input) => input.getClientRects().length > 0)
          .map((input) => ({ name: input.name, height: input.getBoundingClientRect().height }))
          .filter((input) => input.height < 44 - 0.5),
      );
      expect.soft(low, `${label} text inputs`).toEqual([]);
    }

    await drives.cand(page, P1);
    for (const lang of LANGS) {
      for (const path of ['/drives', '/dashboard', ...ACCOUNT_SESSION]) {
        await targets(page, langPath(path, lang), `P1 ${langPath(path, lang)}`);
      }
    }
    await drives.cand(page, P2);
    for (const lang of LANGS) {
      await targets(page, langPath('/drives', lang), `P2 ${langPath('/drives', lang)}`);
    }
    const anonymous = await anonymousContext(browser);
    try {
      const other = await anonymous.newPage();
      for (const lang of LANGS) {
        for (const path of ACCOUNT_OPEN) {
          await targets(other, langPath(path, lang), langPath(path, lang));
        }
      }
    } finally {
      await anonymous.close();
    }
  });

  test('TC-R1-62-36 one h1 and the title on each changed page', async ({
    page,
    browser,
    drives,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(V1280);

    async function titleOf(target: Page, path: string, lang: Lang): Promise<void> {
      const full = langPath(path, lang);
      await open(target, full);
      await structure(target, full);
      const title = await target.title();
      expect.soft(title, full).toMatch(/ – WBPRB$/);
      const at = ACCOUNT_TEXT[lang];
      if (path === '/sign-up') {
        expect
          .soft(title, full)
          .toBe(pageTitle([at['account.signUp.step1'], at['account.signUp.title']]));
      } else if (path === '/sign-up/done') {
        expect.soft(title, full).toBe(pageTitle([at['account.done.title']]));
      } else {
        const h1 = ((await target.locator('h1').textContent()) ?? '').trim();
        expect.soft(title.startsWith(h1), `${full}: ${title} / ${h1}`).toBe(true);
      }
      const exact: Readonly<Record<string, string>> = {
        '/dashboard': pageTitle([t(lang, 'nav.dashboard')]),
        '/drives': pageTitle([t(lang, 'drives.title')]),
        // Owner answer OQ3 (b) of 2026-12-17: the minimal page (before: the not-found title).
        '/admit-cards': pageTitle([t(lang, 'nav.admit')]),
      };
      const expected = exact[path];
      if (expected !== undefined) expect.soft(title, full).toBe(expected);
    }

    for (const who of A11Y_ACCOUNTS) {
      await account(page, drives, who);
      for (const lang of LANGS) {
        for (const path of who.paths) await titleOf(page, path, lang);
        if (who.name === 'DRIVES') {
          for (const path of ACCOUNT_SESSION) await titleOf(page, path, lang);
        }
      }
    }
    expect(pageTitle([t('en', 'nav.dashboard')])).toBe('Dashboard – WBPRB');
    expect(pageTitle([t('bn', 'nav.dashboard')])).toBe('ড্যাশবোর্ড – WBPRB');
    expect(pageTitle([t('en', 'drives.title')])).toBe('Advertisements – WBPRB');
    expect(pageTitle([t('en', 'error.notFoundTitle')])).toBe('Page not found – WBPRB');
    const anonymous = await anonymousContext(browser);
    try {
      const other = await anonymous.newPage();
      await other.setViewportSize(V1280);
      for (const lang of LANGS) {
        for (const path of ACCOUNT_OPEN) await titleOf(other, path, lang);
      }
    } finally {
      await anonymous.close();
    }
  });

  test('TC-R1-62-38 no candidate value in a log; no third-party request', async ({
    page,
    drives,
  }) => {
    test.setTimeout(120_000);
    const dir = readState()?.dir;
    if (dir === undefined) throw new Error('the setup project of the profile tests did not run');
    const files = [
      ...['api.log', 'otp.log', 'worker.log'].map((name) => join(dir, name)),
      PORTAL_LOG,
    ];
    const read = (file: string): Promise<string> => readFile(file, 'utf8').catch(() => '');
    const before = await Promise.all(files.map(read));

    const messages: string[] = [];
    const urls: string[] = [];
    page.on('console', (message) => messages.push(message.text()));
    page.on('pageerror', (error) =>
      messages.push(`${error.name} ${error.message} ${error.stack ?? ''}`),
    );
    page.on('request', (request) => urls.push(request.url()));

    await page.setViewportSize(V1280);
    const input = await drives.cand(page, P1);
    await open(page, '/dashboard');
    const registration = (
      (await page.locator('header .rb-bar-user .rb-id').textContent()) ?? ''
    ).trim();
    expect(registration).toMatch(/^WBPRB\d{2}R\d{7}$/);
    for (const path of ['/drives', '/bn/drives', '/applications']) await open(page, path);
    await page.goto('/admit-cards');
    await loaded(page);

    // Log out on the card, then log in again on the card.
    await open(page, '/log-out');
    const logOut = page.locator('main .rb-account-card').getByRole('button', { name: 'Log out' });
    await expect(async () => {
      if (new URL(page.url()).pathname === '/log-out') await logOut.click();
      await expect(page).not.toHaveURL(`${ORIGIN}/log-out`, { timeout: 2000 });
    }).toPass();
    await open(page, '/log-in');
    const card = page.locator('main .rb-account-card');
    await card.getByLabel('Mobile number or registration number').fill(input.mobile);
    await card.locator('input[type="password"]').fill(input.password);
    await expect(async () => {
      if (new URL(page.url()).pathname === '/log-in') {
        await card.getByRole('button', { name: 'Log in', exact: true }).click();
      }
      await expect(page).not.toHaveURL(/\/log-in/, { timeout: 2000 });
    }).toPass();
    await loaded(page);
    await expect(page.locator('header .rb-bar-user')).toContainText('ANANYA MONDAL');

    const after = await Promise.all(files.map(read));
    const logs = after.map((text, index) => text.slice(before[index]?.length ?? 0)).join('\n');
    const values = ['ANANYA', '1995-06-15', input.email, registration];
    for (const value of values) {
      for (const message of messages) expect.soft(message, value).not.toContain(value);
      expect.soft(logs.includes(value), `log ${value}`).toBe(false);
    }
    // The mobile number as a whole number (no digit next to it). A fixed regex reads each run
    // of digits; no regex is built from a value (SAST rule detect-non-literal-regexp).
    const hasMobile = (text: string): boolean => {
      const runs: readonly string[] = text.match(/\d+/g) ?? [];
      return runs.includes(input.mobile);
    };
    for (const message of messages) expect.soft(hasMobile(message), 'mobile').toBe(false);
    expect.soft(hasMobile(logs), 'log mobile').toBe(false);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      if (url.startsWith('data:') || url.startsWith('blob:')) continue;
      expect.soft(new URL(url).origin, url).toBe(ORIGIN);
      expect.soft(url, url).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
  });
});
