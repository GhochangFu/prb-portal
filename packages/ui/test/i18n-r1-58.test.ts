// R1-58: the texts of the layout-A components (revamp §3 "every new text has both"). Only new keys
// are added; the keys and values of the tree before R1-58 do not change.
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

/** The new keys with their English text (plan Task 6). */
const NEW_EN: Readonly<Record<string, string>> = {
  'strip.lastDate': 'Last date',
  'stepper.locked': 'Locked',
  'stepper.allSteps': 'All steps',
  'apply.saveDraft': 'Save draft',
  'apply.group.profile': 'From your profile',
  'apply.group.advertisement': 'For this advertisement',
  'side.rule': 'Rule',
  'side.result': 'Result',
  'side.help': 'Help',
  'side.information': 'Information to applicants',
  'side.faq': 'FAQ',
};
const NEW = Object.keys(NEW_EN);
/** The keys that later items add (R1-59, R1-60, R1-16): the hash of the tree before R1-58 does not hold them. */
const LATER = [
  'apply.step.preview',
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

/** The existing keys that the new components use. */
const USED = [
  'frame.advtNo',
  'frame.category',
  'frame.fee',
  'frame.completed',
  'frame.inProgress',
  'frame.notStarted',
  'frame.stepOf',
  'frame.progress',
  'frame.stepsLabel',
  'apply.savedAt',
  'apply.saveContinue',
  'apply.editProfile',
  'apply.eligibility.title',
  'field.requiredNote',
  'profile.notGiven',
  'eligible.meets',
  'eligible.fails',
  'eligible.unknown',
  'nav.how',
  'footer.linkQuery',
  'shell.menu',
  'shell.display',
];

/** The SHA-256 of the entries of each file on the tree before R1-58 (395 keys). */
const OLD_SHA256 = {
  en: '334240a6c66ae56b179cccdd2d8ac4ba48854e44638bad8f23d754ad508fcf27',
  bn: '069db0ad1cb78ccc347295001f36c6b022f7067b266db8d9ee844425f184897e',
} as const;

const en = readMessages('en');
const bn = readMessages('bn');

describe('the texts of layout A', () => {
  it('TC-R1-58-42 the old keys and values do not change', () => {
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) => !NEW.includes(key) && !LATER.includes(key),
      );
      expect(createHash('sha256').update(JSON.stringify(old)).digest('hex'), lang).toBe(
        OLD_SHA256[lang],
      );
    }
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort());
    expect(checkTranslations(en, bn)).toEqual([]);
  });

  it('TC-R1-58-42 each new text is in en.json and bn.json', () => {
    for (const key of [...NEW, ...USED]) {
      expect(en[key], `en ${key}`).toBeDefined();
      expect(bn[key], `bn ${key}`).toBeDefined();
    }
    for (const key of NEW) {
      expect(en[key], key).toBe(NEW_EN[key]);
      const value = bn[key] ?? '';
      expect(value, key).toMatch(/[ঀ-৿]/);
      expect(value.replace(/\{[A-Za-z]+\}/g, ''), key).not.toMatch(/[A-Za-z]/);
      expect(key).not.toMatch(/results/i);
      expect(value, key).not.toMatch(/Results|ফলাফল/);
    }
  });
});
