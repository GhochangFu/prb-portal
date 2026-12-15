// R1-16: the texts of the preview step, the confirmation and the 2 declaration sets of 2024. Only
// new keys are added; the keys and values of main do not change.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const CONSTABLE_2024 = ['a', 'b', 'c', 'd', 'e'].map((id) => `declaration.constable2024.${id}`);
const SI_2024 = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => `declaration.si2024.${id}`);

/** The new keys of R1-16, in the order of the files. */
const NEW = [
  'preview.editGroup',
  'preview.profileNote',
  'preview.fileUploaded',
  'preview.checklist.legend',
  'preview.checklist.lead',
  'preview.check.name',
  'preview.check.field',
  'preview.check.post',
  'preview.check.photo',
  'preview.check.signature',
  'preview.declaration.title',
  'preview.declaration.agree',
  'preview.place',
  'preview.lockNote',
  'preview.submit',
  'preview.error.checklist',
  'preview.error.declaration',
  'preview.error.place',
  'preview.error.placeLong',
  'preview.error.placeInvalid',
  'submit.error.profile',
  'submit.error.sections',
  'submit.error.uploads',
  'submit.error.notEligible',
  'submit.error.failed',
  'submit.locked',
  'submitted.title',
  'submitted.number',
  'submitted.on',
  'submitted.pay',
  'submitted.payNote',
  ...CONSTABLE_2024,
  ...SI_2024,
];

/** The existing keys that the item uses with no change. */
const USED = [
  'apply.step.preview',
  'apply.closed',
  'apply.changed',
  'apply.unavailable',
  'apply.editProfile',
  'profile.edit',
  'profile.notGiven',
  'profile.field.name',
  'profile.field.fatherName',
  'profile.field.motherName',
  'upload.stepTitle',
  'upload.previewAlt',
  'errsum.one',
  'errsum.many',
  'title.error',
  'frame.stepOf',
  'frame.progress',
  'frame.completed',
  'frame.inProgress',
  'frame.notStarted',
  'stepper.locked',
  'field.requiredNote',
  'nav.dashboard',
  'nav.applications',
  'nav.admit',
];

/** The SHA-256 of the entries of each file on main before R1-16. */
const MAIN_SHA256 = {
  en: '5baae079b0041426a3c5a76b9f2659af326ea1b1fe0189d45c8eb2afd0263e3b',
  bn: '047442fff64c1d0f9fd4fa7c8beee5ec32bdbe64d20303cd47052eba0b91e821',
} as const;

/**
 * The SHA-256 of the texts of each released declaration set (the values joined with "\n", in the
 * order of the item IDs). A new wording is a new set name.
 */
const SET_SHA256 = {
  constable2024: { en: 'pending', bn: 'pending' },
  si2024: { en: 'pending', bn: 'pending' },
} as const;

const en = readMessages('en');
const bn = readMessages('bn');

/** The keys of a declaration set that are in a file. */
function setKeys(messages: Messages, set: string): string[] {
  return Object.keys(messages)
    .filter((key) => key.startsWith(`declaration.${set}.`))
    .sort();
}

describe('the texts of the preview step and the final submit', () => {
  it('TC-R1-16-58 the keys and values of main do not change', () => {
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      const old = Object.entries(messages).filter(([key]) => !NEW.includes(key));
      expect(sha256(JSON.stringify(old)), lang).toBe(MAIN_SHA256[lang]);
    }
    expect(checkTranslations(en, bn)).toEqual([]);
  });

  it('TC-R1-16-58 each text of the item is in en.json and bn.json', () => {
    expect(new Set(NEW).size).toBe(42);
    for (const key of [...NEW, ...USED]) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(bn[key], `bn ${key}`).toBeTruthy();
    }
  });

  it('TC-R1-16-04 the declaration texts of 2024', () => {
    expect(setKeys(en, 'constable2024')).toEqual(CONSTABLE_2024);
    expect(setKeys(bn, 'constable2024')).toEqual(CONSTABLE_2024);
    expect(setKeys(en, 'si2024')).toEqual(SI_2024);
    expect(setKeys(bn, 'si2024')).toEqual(SI_2024);

    expect(en['declaration.constable2024.a']).toBe(
      'I possess all the Essential Qualifications for the post.',
    );
    expect(en['declaration.constable2024.b']).toContain('the test and medical examination');
    expect(en['declaration.constable2024.b']).not.toContain('tests and');
    expect(en['declaration.constable2024.c']).toBe(
      'I have never been debarred from any examination conducted by any Service Commission / Recruitment Board of the Government of West Bengal.',
    );
    expect(en['declaration.constable2024.d']).toBe(
      'I have / have not been subjected to a criminal investigation involving moral turpitude.',
    );
    expect(en['declaration.constable2024.e']).toMatch(
      /\(applicable only for the candidates in Government service\)\.$/,
    );

    expect(en['declaration.si2024.a']).toBe(en['declaration.constable2024.a']);
    expect(en['declaration.si2024.b']).toContain('tests and medical examination');
    expect(en['declaration.si2024.b']).toBe(
      (en['declaration.constable2024.b'] ?? '').replace(
        'after the test and medical examination',
        'after the tests and medical examination',
      ),
    );
    expect(en['declaration.si2024.c']).toBe(en['declaration.constable2024.c']);
    expect(en['declaration.si2024.d']).toBe(
      'I have not been subjected to a criminal investigation involving moral turpitude.',
    );
    expect(en['declaration.si2024.e']).toMatch(
      /if shortlisted for Personality Test\. \(applicable only for candidates in Government service\)$/,
    );
    expect(en['declaration.si2024.f']).toBe(
      'I have carefully exercised the language option for Final Combined Competitive Examination and shall under no circumstances request for change.',
    );

    for (const key of [...CONSTABLE_2024, ...SI_2024]) {
      const value = bn[key] ?? '';
      expect(value, key).not.toBe('');
      expect(value, key).toMatch(/[ঀ-৿]/);
      expect(value, key).not.toMatch(/[A-Za-z]/);
    }
  });

  it('TC-R1-16-19 the bn texts of the item have no Latin letter', () => {
    for (const key of NEW) {
      const value = bn[key] ?? '';
      expect(value, key).toMatch(/[ঀ-৿]/);
      expect(value.replace(/\{[A-Za-z]+\}/g, ''), key).not.toMatch(/[A-Za-z]/);
    }
  });

  it('R1-16 P3 the texts of a released declaration set do not change', () => {
    // A new wording is a new set name.
    for (const [set, ids] of [
      ['constable2024', CONSTABLE_2024],
      ['si2024', SI_2024],
    ] as const) {
      for (const [lang, messages] of [
        ['en', en],
        ['bn', bn],
      ] as const) {
        const text = ids.map((key) => messages[key] ?? '').join('\n');
        expect(sha256(text), `${set} ${lang}`).toBe(SET_SHA256[set][lang]);
      }
    }
  });

  it('TC-R1-16-54 no text of the item has a code, a status number or the word Error', () => {
    for (const key of NEW) {
      expect(en[key] ?? '', key).not.toMatch(/\b(4\d\d|5\d\d)\b|_|Error/);
    }
  });
});
