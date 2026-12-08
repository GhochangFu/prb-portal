// Shared values and helpers of the e2e tests of the portal (test-case file, "Shared values").
import AxeBuilder from '@axe-core/playwright';
import { AXE_TAGS } from '@prb/ui/testing';
import type { BrowserContext, Locator, Page } from '@playwright/test';

export const V1280 = { width: 1280, height: 800 };
export const V390 = { width: 390, height: 844 };
export const V320 = { width: 320, height: 640 };

export const THEMES = ['light', 'dark', 'contrast'] as const;
export type ThemeName = (typeof THEMES)[number];

export const BASE_URL = 'http://127.0.0.1:3101';

/** Puts the display cookies in the context, as the server sets them. */
export async function setDisplayCookies(
  context: BrowserContext,
  values: { theme?: ThemeName; size?: '90' | '100' | '120' },
): Promise<void> {
  const cookies = [];
  if (values.theme !== undefined) {
    cookies.push({ name: 'prb_theme', value: values.theme, url: BASE_URL });
  }
  if (values.size !== undefined) {
    cookies.push({ name: 'prb_text_size', value: values.size, url: BASE_URL });
  }
  await context.addCookies(cookies);
}

/** The axe violations of the page, as short texts (id and the first target of each node). */
export async function axeViolations(page: Page): Promise<string[]> {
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
