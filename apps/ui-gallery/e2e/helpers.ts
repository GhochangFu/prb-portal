// Shared helpers of the gallery e2e tests (Task 9 of R1-38). `G` is this app on port 3103: each
// fixture of @prb/ui/fixtures is at /<fixture>?lang=en|bn&theme=...&size=..., with the same
// Content-Security-Policy as apps/portal.
import AxeBuilder from '@axe-core/playwright';
import { AXE_TAGS } from '@prb/ui/testing';
import { expect, test, type Locator, type Page } from '@playwright/test';

export const V1600 = { width: 1600, height: 900 } as const;
export const V1280 = { width: 1280, height: 800 } as const;
export const V1279 = { width: 1279, height: 800 } as const;
export const V1200 = { width: 1200, height: 800 } as const;
export const V1199 = { width: 1199, height: 800 } as const;
export const V1100 = { width: 1100, height: 800 } as const;
export const V1024 = { width: 1024, height: 800 } as const;
export const V768 = { width: 768, height: 1024 } as const;
export const V767 = { width: 767, height: 1024 } as const;
export const V390 = { width: 390, height: 844 } as const;
export const V320 = { width: 320, height: 640 } as const;

export const THEMES = ['light', 'dark', 'contrast'] as const;
export type ThemeName = (typeof THEMES)[number];

export interface OpenOptions {
  lang?: 'en' | 'bn';
  theme?: ThemeName;
  size?: '90' | '100' | '120';
  params?: Readonly<Record<string, string>>;
}

/** The path of a fixture with its query. */
export function fixturePath(fixture: string, options: OpenOptions = {}): string {
  const query = new URLSearchParams();
  if (options.lang !== undefined) query.set('lang', options.lang);
  if (options.theme !== undefined) query.set('theme', options.theme);
  if (options.size !== undefined) query.set('size', options.size);
  for (const [key, value] of Object.entries(options.params ?? {})) query.set(key, value);
  const text = query.toString();
  return text === '' ? `/${fixture}` : `/${fixture}?${text}`;
}

/** Loads a fixture, checks the status 200, and waits for the fonts. */
export async function open(page: Page, fixture: string, options: OpenOptions = {}): Promise<void> {
  const response = await page.goto(fixturePath(fixture, options));
  expect(response?.status(), fixture).toBe(200);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/** The least time limit of a test that runs axe (ms): on a busy CI runner axe can take near 30 s. */
export const AXE_TEST_TIMEOUT = 60_000;

/** Raises the time limit of the running test to AXE_TEST_TIMEOUT. A longer limit, or none, stays. */
export function allowAxeTime(): void {
  const info = test.info();
  if (info.timeout !== 0 && info.timeout < AXE_TEST_TIMEOUT) info.setTimeout(AXE_TEST_TIMEOUT);
}

/** axe-core with the tags of the phase A check (ux §11). */
export async function runAxe(page: Page) {
  allowAxeTime();
  return new AxeBuilder({ page }).withTags([...AXE_TAGS]).analyze();
}

/** The first background colour that is not transparent, on the element or an ancestor. */
export async function bgOf(locator: Locator): Promise<string> {
  return locator.evaluate((element) => {
    for (let node: Element | null = element; node !== null; node = node.parentElement) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour !== 'transparent' && colour !== 'rgba(0, 0, 0, 0)') return colour;
    }
    return getComputedStyle(document.documentElement).backgroundColor;
  });
}

/** Collects the console messages about the Content-Security-Policy. */
export function watchCsp(page: Page): string[] {
  const messages: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) messages.push(message.text());
  });
  return messages;
}

/**
 * The elements with a `style` attribute (TC-R1-38-83). Lead change L2: the client script of
 * Next.js makes `<next-route-announcer style="position: absolute;">` itself, with no CSP error;
 * it is not counted.
 */
export async function styledElements(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[style]'))
      .filter((element) => element.tagName.toLowerCase() !== 'next-route-announcer')
      .map((element) => `${element.tagName.toLowerCase()}: ${element.getAttribute('style') ?? ''}`),
  );
}

/** The outline of the element that has the focus, with a short name of the element. */
export async function focusedOutline(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) return null;
    const style = getComputedStyle(element);
    let ground = 'rgb(255, 255, 255)';
    for (let node = element.parentElement; node !== null; node = node.parentElement) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour !== 'transparent' && colour !== 'rgba(0, 0, 0, 0)') {
        ground = colour;
        break;
      }
    }
    const tag = element.tagName.toLowerCase();
    return {
      // The id, the name and the value make the name unique (radios have no text).
      name: [
        tag,
        element.id,
        element.getAttribute('name') ?? '',
        element.getAttribute('value') ?? '',
        (element.getAttribute('aria-label') ?? element.textContent).trim().slice(0, 40),
      ].join(' '),
      tag,
      /** A text input, a select or an OTP box: the ring is on the border (offset 0). */
      isField: element.matches('.rb-input, .rb-select') || element.closest('.rb-otp') !== null,
      inUtilityOrFooter: element.closest('.rb-utility, .rb-footer') !== null,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineOffset: style.outlineOffset,
      outlineColor: style.outlineColor,
      ground,
    };
  });
}
