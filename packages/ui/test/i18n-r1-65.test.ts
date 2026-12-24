// R1-65 and R1-43: the 2 texts of the audit chain status page of the console (plan D18): the
// warning of a late anchor and the text of the rows that a windowed check did not check. Only new
// keys are added; the keys and values of main do not change. The Bengali texts are drafts for the
// Bengali reader of the Board.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations, t } from '../src/text/index.js';
import {
  R1_22_KEYS,
  R1_65_KEYS,
  R1_93_KEYS,
  R1_96_KEYS,
  R1_97_KEYS,
  R1_105_KEYS,
  R1_121_KEYS,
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

const NEW_EN: Readonly<Record<string, string>> = {
  'console.audit.anchorLate': 'Late: no anchor for more than 2 hours',
  'console.audit.rowsNotChecked': 'Rows before seq {seq} were not checked',
};

/** The SHA-256 of the entries of each file on main before R1-65 (main at 5ecf0bd). */
const MAIN_SHA256 = {
  en: 'd3958476ac8e55ef84547a751886db3dbc3f0d928f4453e75b3688c10405b7fa',
  bn: 'a3da9c06b00f8ffdaaa5f0be694c3f968069e2caecaa1003cf87d6fac37516cb',
} as const;

const en = readMessages('en');
const bn = readMessages('bn');

describe('the texts of the audit chain status page', () => {
  it('TC-R1-65-24 the 2 new keys are in en.json and bn.json, and no other key or value changes', () => {
    expect(R1_65_KEYS).toEqual(Object.keys(NEW_EN));
    for (const [key, text] of Object.entries(NEW_EN)) {
      expect(en[key], key).toBe(text);
      const value = bn[key] ?? '';
      expect(value, key).not.toBe('');
      expect(value, key).not.toBe(text);
      expect(value, key).toMatch(/[ঀ-৿]/);
      expect(value, key).toBe(value.normalize('NFC'));
    }
    expect(checkTranslations(en, bn)).toEqual([]);
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      // The keys of R1-22 came to main in parallel (merge of main); they are not keys of main
      // before this item.
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) =>
          !R1_65_KEYS.includes(key) &&
          !R1_93_KEYS.includes(key) &&
          !R1_96_KEYS.includes(key) &&
          !R1_97_KEYS.includes(key) &&
          !R1_105_KEYS.includes(key) &&
          !R1_121_KEYS.includes(key) &&
          !R1_22_KEYS.includes(key),
      );
      expect(sha256(JSON.stringify(old)), lang).toBe(MAIN_SHA256[lang]);
    }
  });

  it('TC-R1-43-32 (text) the Bengali draft of the not-checked text has the seq', () => {
    const text = t('bn', 'console.audit.rowsNotChecked', { seq: '90' });
    expect(text).toContain('90');
    expect(text).toMatch(/[ঀ-৿]/);
    expect(text).not.toContain('Rows');
    expect(text).not.toContain('console.audit');
    expect(text).not.toContain('{seq}');
  });
});
