// Shared values and helpers of the e2e tests of the portal (test-case file, "Shared values").
import AxeBuilder from '@axe-core/playwright';
import { AXE_TAGS } from '@prb/ui/testing';
import { test, type BrowserContext, type Locator, type Page } from '@playwright/test';

export const V1600 = { width: 1600, height: 900 };
export const V1280 = { width: 1280, height: 800 };
export const V1200 = { width: 1200, height: 800 };
export const V1199 = { width: 1199, height: 800 };
export const V1024 = { width: 1024, height: 800 };
export const V768 = { width: 768, height: 1024 };
export const V767 = { width: 767, height: 1024 };
export const V390 = { width: 390, height: 844 };
export const V375 = { width: 375, height: 812 };
export const V320 = { width: 320, height: 640 };

export const THEMES = ['light', 'dark', 'contrast'] as const;
export type ThemeName = (typeof THEMES)[number];

export const BASE_URL = 'http://127.0.0.1:3101';

/**
 * Puts the display cookies in the context, as the server sets them. The cookies are for the URL
 * (default BASE_URL; the profile tests give the origin of their proxy).
 */
export async function setDisplayCookies(
  context: BrowserContext,
  values: { theme?: ThemeName; size?: '90' | '100' | '120' },
  url: string = BASE_URL,
): Promise<void> {
  const cookies = [];
  if (values.theme !== undefined) {
    cookies.push({ name: 'prb_theme', value: values.theme, url });
  }
  if (values.size !== undefined) {
    cookies.push({ name: 'prb_text_size', value: values.size, url });
  }
  await context.addCookies(cookies);
}

/** The least time limit of a test that runs axe (ms): on a busy CI runner axe can take near 30 s. */
export const AXE_TEST_TIMEOUT = 60_000;

/** Raises the time limit of the running test to AXE_TEST_TIMEOUT. A longer limit, or none, stays. */
export function allowAxeTime(): void {
  const info = test.info();
  if (info.timeout !== 0 && info.timeout < AXE_TEST_TIMEOUT) info.setTimeout(AXE_TEST_TIMEOUT);
}

/** The axe violations of the page, as short texts (id and the first target of each node). */
export async function axeViolations(page: Page): Promise<string[]> {
  allowAxeTime();
  const result = await new AxeBuilder({ page }).withTags([...AXE_TAGS]).analyze();
  return result.violations.flatMap((v) =>
    v.nodes.map((node) => `${v.id}: ${node.target.map(String).join(' ')}`),
  );
}

/** Collects the console messages about the Content-Security-Policy. */
export function collectCspMessages(page: Page): string[] {
  const messages: string[] = [];
  page.on('console', (msg) => {
    if (msg.text().includes('Content Security Policy')) messages.push(msg.text());
  });
  return messages;
}

/**
 * Clicks a control that loads a new page (a submit to POST /display, or a link) and waits until
 * the new page has loaded. A mark on the old document shows when it is gone.
 */
export async function clickAndLoad(page: Page, control: Locator): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-e2e-old', '');
  });
  await control.click();
  await page.locator('html[data-e2e-old]').waitFor({ state: 'detached' });
  await page.waitForLoadState('load');
}

/** The colour of the first background that is not transparent, from the element up. */
export function backgroundOf(element: Element): string {
  let node: Element | null = element;
  while (node !== null) {
    const bg = getComputedStyle(node).backgroundColor;
    if (bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return bg;
    node = node.parentElement;
  }
  return 'rgb(255, 255, 255)';
}

/** A CSS value without spaces and with double quotes, to compare a token value. */
export function normalizeCss(value: string): string {
  return value.replace(/\s+/g, '').replace(/'/g, '"').toLowerCase();
}

/**
 * The red, green, blue and alpha parts of `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(...)` or
 * `rgba(...)`, with alpha rounded to 2 decimals. The CSS minifier of next build writes a token
 * colour in a shorter form (`#ffffff` as `#fff`, `rgba(0,0,0,0.7)` as `#000000b3`).
 */
export function rgbaOf(value: string): [number, number, number, number] {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(text)?.[1];
  if (hex !== undefined && [3, 6, 8].includes(hex.length)) {
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((d) => d + d)
            .join('')
        : hex;
    const part = (i: number): number => parseInt(full.slice(i, i + 2), 16);
    const alpha = full.length === 8 ? part(6) / 255 : 1;
    return [part(0), part(2), part(4), Math.round(alpha * 100) / 100];
  }
  const fn = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(text.replace(/\s+/g, ''));
  if (fn !== null) {
    const alpha = fn[4] === undefined ? 1 : Number(fn[4]);
    return [Number(fn[1]), Number(fn[2]), Number(fn[3]), Math.round(alpha * 100) / 100];
  }
  throw new Error(`not a colour: ${value}`);
}
