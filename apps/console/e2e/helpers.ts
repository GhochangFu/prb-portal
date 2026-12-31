// Shared values and helpers of the console e2e tests (test-case file, "Shared values").
import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { AXE_TAGS } from '@prb/ui/testing';

export const V1280 = { width: 1280, height: 800 };
export const V390 = { width: 390, height: 844 };
export const V320 = { width: 320, height: 640 };
export const THEMES = ['light', 'dark', 'contrast'] as const;
export type Theme = (typeof THEMES)[number];

export const BASE_URL = 'http://127.0.0.1:3102';

/** The session cookies of the display settings, for a browser context. */
export function displayCookies(values: { theme?: Theme; size?: '90' | '100' | '120' }) {
  return [
    ...(values.theme === undefined
      ? []
      : [{ name: 'prb_theme', value: values.theme, url: BASE_URL }]),
    ...(values.size === undefined
      ? []
      : [{ name: 'prb_text_size', value: values.size, url: BASE_URL }]),
  ];
}

/** The least time limit of a test that runs axe (ms): on a busy CI runner axe can take near 30 s. */
export const AXE_TEST_TIMEOUT = 60_000;

/** Raises the time limit of the running test to AXE_TEST_TIMEOUT. A longer limit, or none, stays. */
export function allowAxeTime(): void {
  const info = test.info();
  if (info.timeout !== 0 && info.timeout < AXE_TEST_TIMEOUT) info.setTimeout(AXE_TEST_TIMEOUT);
}

/** Opens the menu "Display settings" of the header (R1-161). It works with no JavaScript too. */
export async function openDisplaySettings(page: Page): Promise<void> {
  await page.locator('summary', { hasText: 'Display settings' }).click();
  await expect(page.getByRole('group', { name: 'Text size' })).toBeVisible();
}

/** The 3 navigation landmarks of a signed-in page (R1-161), each with its own name. */
export async function expectConsoleNavigation(page: Page, label: string): Promise<void> {
  for (const name of ['Console', 'Menu groups', 'Breadcrumb']) {
    await expect(page.getByRole('navigation', { name, exact: true }), label).toHaveCount(1);
  }
}

/** `axe` of the test-case file: 0 violations, with the ids in the message when it fails. */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  allowAxeTime();
  const result = await new AxeBuilder({ page }).withTags([...AXE_TAGS]).analyze();
  const found = result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
  expect(found).toEqual([]);
}

/** Collects the console messages that name the Content-Security-Policy. */
export function collectCspMessages(page: Page): string[] {
  const messages: string[] = [];
  page.on('console', (msg) => {
    if (msg.text().includes('Content Security Policy')) messages.push(msg.text());
  });
  return messages;
}

/** The elements with a `style` attribute, without the route announcer of Next.js (lead change L2). */
export function countStyledElements(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      Array.from(document.querySelectorAll('[style]')).filter(
        (element) => element.tagName.toLowerCase() !== 'next-route-announcer',
      ).length,
  );
}

interface TokensJson {
  color: { tokens: { name: string; value: Record<Theme, string> }[] };
}

const tokens = JSON.parse(
  readFileSync(new URL('../../../docs/design-system/tokens.json', import.meta.url), 'utf8'),
) as TokensJson;

/** Two values are the same when they differ only in spaces, quotes or letter case. */
export function normalizeCss(value: string): string {
  return value
    .replace(/"/g, "'")
    .replace(/\s*([,()])\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * One text for a colour in any of the forms `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`:
 * `rgba(r,g,b,a)` with the alpha rounded to 2 decimals. The CSS minifier of `next build` writes
 * `#ffffff` as `#fff` and `rgba(31, 45, 58, 0.56)` as `#1f2d3a8f`: the same colours. Another value
 * gives normalizeCss(value).
 */
export function canonicalCss(value: string): string {
  const text = normalizeCss(value);
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1];
  let parts: number[] | undefined;
  if (hex !== undefined) {
    const digits = hex.length <= 4 ? hex.replace(/./g, (digit) => digit + digit) : hex;
    parts = (digits.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    if (parts.length === 4) parts[3] = (parts[3] ?? 255) / 255;
  }
  const rgb = /^rgba?\(([\d.]+),([\d.]+),([\d.]+)(?:,([\d.]+))?\)$/.exec(text);
  if (rgb !== null) {
    const [, r, g, b, a] = rgb;
    parts = [r, g, b, a ?? '1'].map(Number);
  }
  if (parts === undefined) return text;
  const [r, g, b, a = 1] = parts;
  return `rgba(${String(r)},${String(g)},${String(b)},${String(Math.round(a * 100) / 100)})`;
}

/**
 * The 63 expected values of one theme (TC-R1-38-88): the 62 colour tokens of tokens.json, with
 * each alias `{name}` resolved, and `--font-sans`. The sans stack of tokens.json names Noto Sans
 * Devanagari; owner decision 2 removes it (TC-R1-38-04).
 */
export function expectedTokenValues(theme: Theme): Record<string, string> {
  const byName = new Map(tokens.color.tokens.map((token) => [token.name, token.value[theme]]));
  const resolve = (value: string): string => {
    const alias = /^\{(.+)\}$/.exec(value)?.[1];
    return alias === undefined ? value : resolve(byName.get(alias) ?? `missing ${alias}`);
  };
  const expected: Record<string, string> = {};
  for (const [name, value] of byName) expected[`--${name}`] = canonicalCss(resolve(value));
  expected['--font-sans'] = canonicalCss(
    '"Public Sans", "Noto Sans Bengali", system-ui, sans-serif',
  );
  return expected;
}

// Checks that a text does not have a word (as expectNotInText of apps/api/test/helpers.ts). A word
// of digits only (a database error code such as "42601") counts only as a whole number: not inside
// a random ID (a UUID, a trace or span ID of 16 or more hexadecimal characters) and not inside a
// longer number.
export function expectNotInText(text: string, word: string, label?: string): void {
  if (!/^[0-9]+$/.test(word)) {
    expect(text, label ?? word).not.toContain(word);
    return;
  }
  const clean = text
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/[0-9a-f]{16,}/gi, '<hex>');
  expect(hasWholeWord(clean, word), label ?? word).toBe(false);
}

const LETTER_OR_DIGIT = /[0-9A-Za-z]/;

// True when `word` is in `text` with no letter or digit just before or just after it.
function hasWholeWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + word.length);
    if (!LETTER_OR_DIGIT.test(before) && !LETTER_OR_DIGIT.test(after)) return true;
  }
  return false;
}
