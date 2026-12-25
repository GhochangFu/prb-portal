// R1-60: the texts of the upload step with the legacy content (revamp §3 "every new text has
// both", §8, §9.1). Only new keys are added; the keys and values of main do not change.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import { R1_16_KEYS, R1_23_KEYS } from './support/i18n-keys.js';
import {
  R1_17_KEYS,
  R1_60_EN,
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

/** The new keys of R1-60 with their English text (plan Task 1). */
const NEW_EN = R1_60_EN;
const NEW = Object.keys(NEW_EN);

/** The existing keys that the item uses with no change. */
const USED = [
  'upload.stepTitle',
  'upload.choosePhoto',
  'upload.chooseSignature',
  'upload.chooseFile',
  'upload.replace',
  'upload.specSize',
  'upload.specPixels',
  'upload.fileLine',
  'upload.missing',
  'upload.stepDone',
  'upload.done',
  'upload.error.failed',
  'upload.crop.title',
  'upload.crop.titleSignature',
  'upload.crop.area',
  'upload.crop.usePhoto',
  'upload.crop.useSignature',
  'upload.crop.cancel',
  'upload.crop.zoomIn',
  'upload.crop.zoomOut',
  'upload.previewAlt',
  'modal.close',
  'apply.changed',
  'apply.closed',
  'apply.yes',
  'apply.no',
  'apply.savedAt',
  'apply.saveContinue',
  'frame.stepOf',
  'field.requiredNote',
];

/** The keys whose Bengali value has no word (a file type or 2 placeholders only). */
const NO_WORD = ['upload.chip.jpeg', 'upload.chip.pdf', 'upload.rules.line'];

/** The Latin parts that a Bengali value can have (plan Task 1). */
const LATIN_ALLOWED = [
  /\{[A-Za-z]+\}/g,
  /MD\. ABC DEF/g,
  /Md\. Abc Def/g,
  /ABC DEF/g,
  /Abc Def/g,
  /KB/g,
  /JPEG/g,
  /PDF/g,
];

/** The SHA-256 of the entries of each file on main before R1-60. */
const MAIN_SHA256 = {
  en: '5baae079b0041426a3c5a76b9f2659af326ea1b1fe0189d45c8eb2afd0263e3b',
  bn: '047442fff64c1d0f9fd4fa7c8beee5ec32bdbe64d20303cd47052eba0b91e821',
} as const;

/** The value of the old key `upload.crop.help` on main (it stays in the files, P10). */
const MAIN_CROP_HELP = 'Move the picture and zoom until your face or signature fills the frame.';

const en = readMessages('en');
const bn = readMessages('bn');

describe('the texts of the upload step with the legacy content', () => {
  it('TC-R1-60-66 the keys and values of main do not change', () => {
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      // R1-16 adds its keys after R1-60: the hash of main before R1-60 does not hold them.
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) =>
          !NEW.includes(key) &&
          !R1_16_KEYS.includes(key) &&
          !R1_17_KEYS.includes(key) &&
          !R1_23_KEYS.includes(key) &&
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
      expect(createHash('sha256').update(JSON.stringify(old)).digest('hex'), lang).toBe(
        MAIN_SHA256[lang],
      );
    }
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort());
    expect(checkTranslations(en, bn)).toEqual([]);
  });

  it('TC-R1-60-66 each new text is in en.json and bn.json', () => {
    for (const [key, value] of Object.entries(NEW_EN)) {
      expect(en[key], `en ${key}`).toBe(value);
    }
    for (const key of [...NEW, ...USED]) {
      expect(en[key], `en ${key}`).toBeDefined();
      expect(bn[key], `bn ${key}`).toBeDefined();
    }
    for (const key of NEW) {
      const value = bn[key] ?? '';
      expect(value, key).not.toBe('');
      if (!NO_WORD.includes(key)) expect(value, key).toMatch(/[ঀ-৿]/);
      const rest = LATIN_ALLOWED.reduce((text, part) => text.replace(part, ''), value);
      expect(rest, key).not.toMatch(/[A-Za-z]/);
    }
  });

  it('TC-R1-60-66, TC-R1-60-34 no new key has the text "face or signature"', () => {
    for (const key of NEW) {
      expect(en[key] ?? '', key).not.toContain('face or signature');
    }
    expect(en['upload.crop.help']).toBe(MAIN_CROP_HELP);
  });

  it('TC-R1-60-05 (text) the warning has the 3 facts', () => {
    const enWarning = en['upload.warning.recentPhoto'] ?? '';
    expect(enWarning).toContain('3 months');
    expect(enWarning).toContain('compares');
    expect(enWarning).toContain('rejected');
    const bnWarning = bn['upload.warning.recentPhoto'] ?? '';
    expect(bnWarning).toContain('৩');
    expect(bnWarning).not.toMatch(/[0-9]/);
  });

  it('TC-R1-60-54 (texts) the 2 declaration texts', () => {
    expect(en['upload.declaration.photo']).toBe(
      'I have seen how the photo must look, and I uploaded and cropped it accordingly.',
    );
    expect(en['upload.declaration.signature']).toBe(
      'I have seen how to sign, and I uploaded and cropped it accordingly.',
    );
  });
});
