// The shared values and helpers of the e2e tests of the other candidate screens in layout A
// (R1-62, revamp §6.5): the cards of /drives at T1, the destinations of the dashboard, the account
// pages, and the reads of boxes, columns, targets and the footer. The test data is synthetic.
import { expect, type Locator, type Page } from '@playwright/test';

export { boxOf, cutTexts, type Box } from '../drives/layout-world';
export { clickUntil } from '../applications/applications-world';

/** Tall screens: each short page has no scroll (as in TC-R1-58-24). */
export const T1280 = { width: 1280, height: 1400 };
export const T390 = { width: 390, height: 1800 };

/** The 3 cards of /drives at T1, in this order. */
export const CARDS = [
  {
    name: 'KP Constable / Lady Constable 2024',
    number: 'KPCONSLADYCONS24',
    last: '29 March 2024, 11:59 pm',
  },
  {
    name: 'WBP Constable / Lady Constable 2024',
    number: 'CONLADYCON24',
    last: '5 April 2024, 11:59 pm',
  },
  { name: 'WBP SI / LSI 2024', number: 'SUBINSP2024', last: undefined },
] as const;

/** The 4 tiles of the dashboard, in order (R1-97): the key of the label and the path. */
export const DESTS = [
  { key: 'dashboard.tile.lastDate', path: '/drives' },
  { key: 'dashboard.tile.profile', path: '/profile' },
  { key: 'dashboard.tile.applications', path: '/applications' },
  { key: 'dashboard.tile.admit', path: '/admit-cards' },
] as const;

/**
 * The empty line of the Admit cards page (owner answer OQ3 (b) of 2026-12-17, key
 * `admitCards.empty`). The test keeps the texts, so a red run fails on the page, not on the key.
 */
export const ADMIT_EMPTY = {
  en: 'You have no admit card yet.',
  bn: 'আপনার এখনও কোনো অ্যাডমিট কার্ড নেই।',
} as const;

/** The account pages that open with no session. */
export const ACCOUNT_OPEN = ['/log-in', '/sign-up', '/reset-password'] as const;
/** The account pages that need a session. */
export const ACCOUNT_SESSION = [
  '/sign-up/done',
  '/log-out',
  '/account/change-email',
  '/account/change-mobile',
] as const;

/** The path in the language: '/bn' before the path for Bengali. */
export function langPath(path: string, lang: 'en' | 'bn'): string {
  return lang === 'bn' ? `/bn${path}` : path;
}

/** Waits for the hydration of the header (.rb-bar-panel[data-open]) and for the fonts. */
export async function loaded(page: Page): Promise<void> {
  await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * Clicks the header button (default name 'Menu') until aria-expanded is 'true'. A click can come
 * before hydration (TC-R1-58-43).
 */
export async function openMenu(page: Page, name = 'Menu'): Promise<void> {
  const button = page.locator('header').getByRole('button', { name, exact: true });
  await expect(async () => {
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
  }).toPass();
}

export interface Bottom {
  footerTop: number;
  footerBottom: number;
  mainBottom: number;
  scrollHeight: number;
  innerHeight: number;
  position: string;
  inFooter: boolean;
}

/** The footer and main boxes of e2e/frame.spec.ts (TC-R1-58-24). */
export async function bottomOf(page: Page): Promise<Bottom> {
  return page.evaluate(() => {
    const footer = document.querySelector('footer');
    const main = document.querySelector('main');
    if (footer === null || main === null) throw new Error('no footer or main');
    const box = footer.getBoundingClientRect();
    return {
      footerTop: box.top + window.scrollY,
      footerBottom: box.bottom + window.scrollY,
      mainBottom: main.getBoundingClientRect().bottom + window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      position: getComputedStyle(footer).position,
      inFooter: document.elementFromPoint(10, window.innerHeight - 1)?.closest('footer') != null,
    };
  });
}

/** true when the bottom of the element is at most window.innerHeight after window.scrollTo(0, 0). */
export async function inFirstScreen(page: Page, locator: Locator): Promise<boolean> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  return locator.evaluate(
    (element) => element.getBoundingClientRect().bottom <= window.innerHeight + 0.5,
  );
}

/** The number of different `left` values (0.5 px) of the direct children of the element. */
export async function columnsOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const lefts: number[] = [];
    for (const child of Array.from(element.children)) {
      const left = child.getBoundingClientRect().left;
      if (!lefts.some((value) => Math.abs(value - left) <= 0.5)) lefts.push(left);
    }
    return lefts.length;
  });
}

/**
 * `main a, main button, main input, main select` that are visible and smaller than `min` x `min`
 * px (not a link inside a sentence: its parent has other text).
 */
export async function smallTargets(page: Page, min: number): Promise<string[]> {
  return page.evaluate((least) => {
    const small: string[] = [];
    const targets = document.querySelectorAll<HTMLElement>(
      'main a, main button, main input, main select',
    );
    for (const element of Array.from(targets)) {
      if (element.getClientRects().length === 0) continue;
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden') continue;
      if (element.tagName === 'A') {
        const parent = element.parentElement;
        const own = element.textContent.trim();
        const all = (parent?.textContent ?? '').trim();
        if (parent !== null && all !== own) continue;
      }
      const box = element.getBoundingClientRect();
      if (box.width < least - 0.5 || box.height < least - 0.5) {
        const name = element.textContent.trim() || (element.getAttribute('name') ?? '');
        small.push(
          `${element.tagName.toLowerCase()} ${name} ${String(box.width)}x${String(box.height)}`,
        );
      }
    }
    return small;
  }, min);
}

export interface ContentBox {
  left: number;
  right: number;
  width: number;
}

/** The content box of the element: its border box less its borders and paddings. */
export async function contentBoxOf(locator: Locator): Promise<ContentBox> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const left = r.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const right = r.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    return { left, right, width: right - left };
  });
}
