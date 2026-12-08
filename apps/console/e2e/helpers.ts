// Shared values and helpers of the console e2e tests (test-case file, "Shared values").
import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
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

/** `axe` of the test-case file: 0 violations, with the ids in the message when it fails. */
export async function expectNoAxeViolations(page: Page): Promise<void> {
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
 * The 49 expected values of one theme (TC-R1-38-88): the 48 colour tokens of tokens.json, with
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
  for (const [name, value] of byName) expected[`--${name}`] = normalizeCss(resolve(value));
  expected['--font-sans'] = normalizeCss(
    '"Public Sans", "Noto Sans Bengali", system-ui, sans-serif',
  );
  return expected;
}
