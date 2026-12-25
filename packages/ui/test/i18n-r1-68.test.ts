// R1-68: the text of a cancelled application on "My applications" (decision cancel of a held
// application). Only 1 new key is added; the keys and values of main do not change. The Bengali
// text is a draft for the Bengali reader of the Board.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import {
  R1_17_KEYS,
  R1_22_KEYS,
  R1_61_KEYS,
  R1_62_KEYS,
  R1_65_KEYS,
  R1_93_KEYS,
  R1_96_KEYS,
  R1_97_KEYS,
  R1_105_KEYS,
  R1_121_KEYS,
  R1_68_KEYS,
  beforeR1104,
} from './support/i18n-later.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const KEY = 'applications.state.cancelled';

/** The SHA-256 of the entries of each file on main before R1-68 (main at c6fd37d). */
const MAIN_SHA256 = {
  en: 'ba82684ca363aab2c55e730b1b782f931294ed62f39c602e9ae97c09f435e23b',
  bn: '57651b36224f4b95380c7661e510dc0d8ca03715a680e244cb0caa844d573982',
} as const;

const en = readMessages('en');
const bn = readMessages('bn');

describe('the text of a cancelled application', () => {
  it('TC-R1-68-74 (keys) the key applications.state.cancelled is new in en.json and bn.json, and no other key or value changes', () => {
    expect(R1_68_KEYS).toEqual([KEY]);
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      // R1-17, R1-61 and R1-62 keys came later to main (merges of main); they are not keys of main at
      // c6fd37d.
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) =>
          key !== KEY &&
          !R1_17_KEYS.includes(key) &&
          !R1_61_KEYS.includes(key) &&
          !R1_62_KEYS.includes(key) &&
          !R1_22_KEYS.includes(key) &&
          !R1_65_KEYS.includes(key) &&
          !R1_93_KEYS.includes(key) &&
          !R1_96_KEYS.includes(key) &&
          !R1_97_KEYS.includes(key) &&
          !R1_105_KEYS.includes(key) &&
          !R1_121_KEYS.includes(key),
      );
      expect(sha256(JSON.stringify(old)), lang).toBe(MAIN_SHA256[lang]);
    }
    expect(en[KEY]).toBe('Cancelled');
    expect(bn[KEY]).toBe('বাতিল');
    const value = bn[KEY] ?? '';
    expect(value).toMatch(/^[ঀ-৿ ]+$/);
    expect(value).toBe(value.normalize('NFC'));
    expect(checkTranslations(en, bn)).toEqual([]);
  });
});
