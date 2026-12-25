// R1-62: the texts of the other candidate screens in layout A (revamp §3 "every new text has
// both"). Only 6 new keys are added; the keys and values of main do not change. The Bengali texts
// are drafts for the Bengali reader of the Board.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import {
  R1_17_KEYS,
  R1_22_KEYS,
  R1_61_KEYS,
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

/** The new keys of R1-62 with their texts (plan Task 3). */
const NEW: Readonly<Record<string, { en: string; bn: string }>> = {
  'drives.badge.eligible': { en: 'You can apply', bn: 'আপনি আবেদন করতে পারবেন' },
  'drives.badge.not_eligible': { en: 'You cannot apply', bn: 'আপনি আবেদন করতে পারবেন না' },
  'drives.badge.unknown': {
    en: 'Checked in the application form',
    bn: 'আবেদনপত্রে যাচাই করা হবে',
  },
  'drives.badge.profile_incomplete': {
    en: 'Complete your profile',
    bn: 'প্রোফাইল সম্পূর্ণ করুন',
  },
  'dashboard.lead': {
    en: 'Go to the advertisements, your applications, your admit cards and your profile.',
    bn: 'বিজ্ঞপ্তি, আপনার আবেদন, অ্যাডমিট কার্ড ও প্রোফাইলে যান।',
  },
  // Owner answer OQ3 (b) of 2026-12-17: the empty line of the minimal Admit cards page.
  'admitCards.empty': {
    en: 'You have no admit card yet.',
    bn: 'আপনার এখনও কোনো অ্যাডমিট কার্ড নেই।',
  },
};

/** The keys of main that the item uses. */
const USED = [
  'drives.title',
  'drives.intro',
  'drives.empty',
  'drives.advertisementNo',
  'drives.fee',
  'drives.noFee',
  'drives.lastDate',
  'drives.lastDateNoFee',
  'drives.opensOn',
  'drives.start',
  'drives.cannotApply',
  'drives.cannotApplyHelp',
  'drives.editProfile',
  'drives.profileIncomplete',
  'drives.completeProfile',
  'nav.dashboard',
  'nav.adverts',
  'nav.applications',
  'nav.admit',
  'nav.profile',
  'frame.category',
  'error.notFoundTitle',
  'error.notFoundBody',
  'error.home',
];

/** The SHA-256 of the entries of each file on main before R1-62. */
const MAIN_SHA256 = {
  en: 'ba82684ca363aab2c55e730b1b782f931294ed62f39c602e9ae97c09f435e23b',
  bn: '57651b36224f4b95380c7661e510dc0d8ca03715a680e244cb0caa844d573982',
} as const;

const en = readMessages('en');
const bn = readMessages('bn');

describe('the texts of the other candidate screens in layout A', () => {
  it('TC-R1-62-37 the keys and values of main do not change', () => {
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      // R1-17 merged into main after this hash: its keys are left out, as the other text tests do.
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) =>
          !(key in NEW) &&
          !R1_17_KEYS.includes(key) &&
          !R1_61_KEYS.includes(key) &&
          !R1_68_KEYS.includes(key) &&
          !R1_22_KEYS.includes(key) &&
          !R1_65_KEYS.includes(key) &&
          !R1_93_KEYS.includes(key) &&
          !R1_96_KEYS.includes(key) &&
          !R1_97_KEYS.includes(key) &&
          !R1_105_KEYS.includes(key) &&
          !R1_121_KEYS.includes(key),
      );
      expect(createHash('sha256').update(JSON.stringify(old)).digest('hex'), lang).toBe(
        MAIN_SHA256[lang],
      );
    }
    expect(checkTranslations(en, bn)).toEqual([]);
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort());
  });

  it('TC-R1-62-37 each text of the item is in en.json and bn.json', () => {
    for (const [key, value] of Object.entries(NEW)) {
      expect(en[key], `en ${key}`).toBe(value.en);
      expect(bn[key], `bn ${key}`).toBe(value.bn);
    }
    for (const key of USED) {
      expect(en[key], `en ${key}`).toBeDefined();
      expect(bn[key], `bn ${key}`).toBeDefined();
    }
    for (const key of Object.keys(NEW)) {
      const value = bn[key] ?? '';
      expect(value, key).toMatch(/[ঀ-৿]/);
      expect(value.replace(/\{[A-Za-z]+\}/g, ''), key).not.toMatch(/[A-Za-z]/);
    }
  });
});
