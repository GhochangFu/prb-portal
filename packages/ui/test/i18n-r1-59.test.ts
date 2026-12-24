// R1-59: the texts of the application form in layout A (revamp §3 "every new text has both"). Only
// 1 new key is added; the keys and values of main do not change.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import { R1_16_KEYS, R1_23_KEYS } from './support/i18n-keys.js';
import {
  R1_17_KEYS,
  R1_60_KEYS,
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

/** The new keys of R1-59. */
const NEW = ['apply.step.preview'];
/** The keys that later items add (R1-60, R1-16): the hash of main before R1-59 does not hold them. */
const LATER = [
  ...R1_60_KEYS,
  ...R1_16_KEYS,
  ...R1_17_KEYS,
  ...R1_23_KEYS,
  ...R1_61_KEYS,
  ...R1_69_KEYS,
  ...R1_62_KEYS,
  ...R1_68_KEYS,
  ...R1_22_KEYS,
  ...R1_65_KEYS,
  ...R1_93_KEYS,
  ...R1_96_KEYS,
  ...R1_97_KEYS,
  ...R1_105_KEYS,
  ...R1_121_KEYS,
];

/** The keys that the item uses. */
const USED = [
  'frame.advtNo',
  'frame.category',
  'frame.fee',
  'strip.lastDate',
  'frame.breadcrumb',
  'nav.adverts',
  'frame.stepsLabel',
  'frame.progress',
  'frame.stepOf',
  'frame.completed',
  'frame.inProgress',
  'frame.notStarted',
  'stepper.locked',
  'stepper.allSteps',
  'upload.stepTitle',
  'apply.group.profile',
  'apply.group.advertisement',
  'apply.editProfile',
  'apply.savedAt',
  'apply.saveContinue',
  'field.requiredNote',
  'apply.eligibility.title',
  'side.rule',
  'side.result',
  'side.help',
  'side.information',
  'nav.how',
  'side.faq',
  'footer.linkQuery',
  'eligible.meets',
  'eligible.fails',
  'eligible.unknown',
  'apply.start.title',
  'apply.start.lead',
  'apply.start.button',
  'apply.start.failed',
  'apply.unavailable',
  'apply.changed',
  'apply.failed',
  'apply.tooLarge',
  'apply.notOpen',
  'apply.closed',
  'drives.cannotApply',
  'drives.editProfile',
  'profile.notGiven',
];

/** The SHA-256 of the entries of each file on main before R1-59. */
const MAIN_SHA256 = {
  en: '206a40e65004e97ec4db3ff92f19212026da951b554239432052fb012376ccd6',
  bn: 'e4f1ca2c696e09217e540e4609a960d35080fc6feddc719fd7fe2b9dbe7db578',
} as const;

const en = readMessages('en');
const bn = readMessages('bn');

describe('the texts of the application form in layout A', () => {
  it('TC-R1-59-52 the keys and values of main do not change', () => {
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) => !NEW.includes(key) && !LATER.includes(key),
      );
      expect(createHash('sha256').update(JSON.stringify(old)).digest('hex'), lang).toBe(
        MAIN_SHA256[lang],
      );
    }
    expect(checkTranslations(en, bn)).toEqual([]);
  });

  it('TC-R1-59-52 each text of the item is in en.json and bn.json', () => {
    for (const key of [...NEW, ...USED]) {
      expect(en[key], `en ${key}`).toBeDefined();
      expect(bn[key], `bn ${key}`).toBeDefined();
    }
    expect(en['apply.step.preview']).toBe('Preview and submit');
    for (const key of NEW) {
      const value = bn[key] ?? '';
      expect(value, key).toMatch(/[ঀ-৿]/);
      expect(value.replace(/\{[A-Za-z]+\}/g, ''), key).not.toMatch(/[A-Za-z]/);
    }
  });
});
