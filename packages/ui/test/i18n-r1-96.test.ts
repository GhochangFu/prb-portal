// R1-96: the only new texts are the 2 names of the show-password button (owner decision 7 of
// 2026-12-22). Each other key and value is the same as on main before R1-96.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  R1_96_KEYS,
  R1_97_KEYS,
  R1_105_KEYS,
  R1_121_KEYS,
  beforeR1104,
} from './support/i18n-later.js';

/** The SHA-256 of the entries of each file on main before R1-96. */
const OLD_SHA256 = {
  en: 'f58c3037f22bf4f561988ca91eb6bc88a5efd45f31306bcab4eca8a19f5e7a09',
  bn: '71f846dfd13097943075be16d8a051c05b7a112fec028abfe7af56ca0be3d20a',
} as const;

function read(lang: 'en' | 'bn'): Record<string, string> {
  const url = new URL(`../i18n/${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Record<string, string>;
}

describe('the texts of R1-96', () => {
  for (const lang of ['en', 'bn'] as const) {
    it(`TC-R1-96-51 ${lang}: no old text changes, and the 2 new texts are there`, () => {
      const messages = read(lang);
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) =>
          !R1_96_KEYS.includes(key) &&
          !R1_97_KEYS.includes(key) &&
          !R1_105_KEYS.includes(key) &&
          !R1_121_KEYS.includes(key),
      );
      expect(createHash('sha256').update(JSON.stringify(old)).digest('hex')).toBe(OLD_SHA256[lang]);
      for (const key of R1_96_KEYS) expect(messages[key], key).toBeTruthy();
    });
  }

  it('TC-R1-96-51 the English and the Bengali texts', () => {
    const [en, bn] = [read('en'), read('bn')];
    expect(R1_96_KEYS.map((key) => en[key])).toEqual(['Show password', 'Hide password']);
    // A draft for the Bengali reader of the Board.
    expect(R1_96_KEYS.map((key) => bn[key])).toEqual(['পাসওয়ার্ড দেখান', 'পাসওয়ার্ড লুকান']);
  });
});
