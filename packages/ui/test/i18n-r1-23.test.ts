// R1-23: the texts of the page "My applications". Only new keys are added; the keys and values of
// main do not change.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import { R1_23_KEYS } from './support/i18n-keys.js';
import {
  R1_17_KEYS,
  R1_61_KEYS,
  R1_62_KEYS,
  R1_65_KEYS,
  R1_93_KEYS,
  R1_96_KEYS,
  R1_97_KEYS,
  R1_105_KEYS,
  R1_121_KEYS,
  R1_68_KEYS,
  R1_69_KEYS,
  R1_22_KEYS,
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

/** The new keys of R1-23. */
const NEW = R1_23_KEYS;

/** The existing keys that the item uses with no change. */
const USED = [
  'nav.applications',
  'nav.adverts',
  'nav.dashboard',
  'nav.admit',
  'submitted.number',
  'submitted.pay',
  'submitted.payNote',
];

/** The SHA-256 of the entries of each file on main before R1-23 (main at 521bd5d1). */
const MAIN_SHA256 = {
  en: '121fb8448b83a9d394ae3a21d9a24e4ea90a835e3ceefbc319713f42f5a25a19',
  bn: '003c277c1e37313d2f9888ccf1ab5b519c3cc366b2f7c21446be15d5d6d4cacb',
} as const;

/** The English texts of the item (plan L6 and Task 4). */
const EN: Readonly<Record<string, string>> = {
  'applications.intro': 'Your applications in each recruitment drive, with the next step.',
  'applications.state.draft': 'Draft – not submitted',
  'applications.state.complete': 'Submitted – complete',
  'applications.state.feeDue': 'Submitted – fee not paid',
  'applications.state.other': 'In process',
  'applications.action.continue': 'Continue the application',
  'applications.action.view': 'View the application',
  'applications.changed': 'Last change: {date}',
  'applications.empty.title': 'You have no applications yet.',
  'applications.empty.body': 'When you start an application, it shows here.',
  'applications.empty.action': 'See the advertisements',
  'applications.started': 'Started: {date}',
};

const en = readMessages('en');
const bn = readMessages('bn');

describe('the texts of the page My applications', () => {
  it('TC-R1-23-29 (keys) the keys and values of main do not change', () => {
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      // R1-69, R1-17 and R1-68 keys came later to main; they are not keys of main at 521bd5d1.
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) =>
          !NEW.includes(key) &&
          !R1_17_KEYS.includes(key) &&
          !R1_61_KEYS.includes(key) &&
          !R1_69_KEYS.includes(key) &&
          !R1_62_KEYS.includes(key) &&
          !R1_68_KEYS.includes(key) &&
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
    expect(checkTranslations(en, bn)).toEqual([]);
  });

  it('TC-R1-23-29 (keys) each text of the item is in en.json and bn.json', () => {
    expect(new Set(NEW).size).toBe(12);
    for (const key of [...NEW, ...USED]) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(bn[key], `bn ${key}`).toBeTruthy();
    }
    expect(Object.keys(EN)).toEqual([...NEW]);
    for (const key of NEW) {
      expect(en[key], key).toBe(EN[key]);
    }
    expect(bn['nav.applications']).toBe('আমার আবেদন');
  });

  it('TC-R1-23-29 (keys) the bn texts are Bengali and in NFC', () => {
    for (const key of NEW) {
      const value = bn[key] ?? '';
      expect(value, key).toMatch(/[ঀ-৿]/);
      expect(value.replace(/\{date\}/g, ''), key).not.toMatch(/[A-Za-z]/);
      expect(value, key).toBe(value.normalize('NFC'));
      if ((en[key] ?? '').includes('{date}')) {
        expect(value, key).toContain('{date}');
      }
    }
  });

  it('R1-23 L6 no text of the item has a code, a status number or the word Error', () => {
    for (const key of NEW) {
      expect(en[key] ?? '', key).not.toMatch(/\b(4\d\d|5\d\d)\b|_|Error/);
    }
  });
});
