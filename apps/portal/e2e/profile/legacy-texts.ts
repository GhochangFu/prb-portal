// The texts of en.json and bn.json for the R1-61 profile specs, and 2 small helpers of the
// specs: the Bengali letters check and the code points of a text.
import { readFileSync } from 'node:fs';

function load(name: 'en' | 'bn'): Record<string, string> {
  return JSON.parse(
    readFileSync(new URL(`../../../../packages/ui/i18n/${name}.json`, import.meta.url), 'utf8'),
  ) as Record<string, string>;
}

const EN = load('en');
const BN = load('bn');

export function en(key: string): string {
  const value = EN[key];
  if (value === undefined) throw new Error(`en.json has no key ${key}`);
  return value;
}

export function bn(key: string): string {
  const value = BN[key];
  if (value === undefined) throw new Error(`bn.json has no key ${key}`);
  return value;
}

/** A text with 1 or more letters of the Bengali block U+0980 to U+09FF. */
export const BENGALI_LETTER = /[ঀ-৿]/;

export function codePoints(text: string): number[] {
  const points: number[] = [];
  for (const char of text) points.push(char.codePointAt(0) ?? 0);
  return points;
}

// The names of the 8 religions and the 3 communities (TC-R1-61-01), the same on both pages.
export const RELIGION_NAMES = [
  'Hinduism',
  'Islam',
  'Christianity',
  'Sikhism',
  'Jainism',
  'Buddhism',
  'Jewish',
  'Others',
] as const;
export const COMMUNITY_NAMES = ['Rajbansi', 'Garwali', 'Gorkha'] as const;
