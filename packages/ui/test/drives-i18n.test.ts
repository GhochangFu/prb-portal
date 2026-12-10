// The texts of the drive list (R1-13 Task 7): the keys in en.json and bn.json.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');

/** The reason codes of the answer of `GET /candidate/v1/drives`. */
const REASON_CODES = [
  'over_age',
  'under_age',
  'no_band',
  'depends_on_claim',
  'depends_on_form',
] as const;

/** The English text of each new key. `drives.title` is the text of `nav.adverts`. */
const NEW_KEYS: Readonly<Record<string, string>> = {
  'eligible.unknown': 'Checked in the application form',
  'drives.title': 'Advertisements',
  'drives.intro':
    'These advertisements are open now or open soon. The results come from your profile. The application form makes the final check.',
  'drives.empty': 'No advertisement is open now.',
  'drives.advertisementNo': 'Advertisement no. {number}',
  'drives.lastDate': 'Last date to apply and pay: {date}',
  'drives.opensOn': 'Opens on {date}',
  'drives.fee': 'Fee for your category: {amount}',
  'drives.start': 'Start application',
  'drives.cannotApply': 'You cannot apply to this advertisement.',
  'drives.cannotApplyHelp':
    'If a detail in your profile is wrong, correct it and open this page again.',
  'drives.editProfile': 'Edit profile',
  'drives.profileIncomplete':
    'Your profile is not complete. Complete these sections to see if you can apply: {sections}.',
  'drives.completeProfile': 'Complete your profile',
  'drives.sectionsMissing':
    'Complete these profile sections before you submit an application: {sections}.',
  'drives.reason.over_age': 'Your age is above the upper limit.',
  'drives.reason.under_age': 'Your age is below the lower limit.',
  'drives.reason.no_band': 'No age limit of this advertisement applies to your details.',
  'drives.reason.depends_on_claim':
    'A service group or a departmental claim can give a higher age limit. The application form checks it.',
  'drives.reason.depends_on_form': 'The result depends on a choice in the application form.',
};

describe('drive list texts', () => {
  it('TC-R1-13-21 (i18n keys) each new key is in en.json and bn.json, and each reason code has a text', () => {
    expect(Object.keys(NEW_KEYS)).toHaveLength(20);
    for (const [key, text] of Object.entries(NEW_KEYS)) {
      expect(en[key], key).toBe(text);
      expect(bn[key], key).toBeTypeOf('string');
      expect(bn[key]?.trim(), key).not.toBe('');
      expect(bn[key], key).toBe(bn[key]?.normalize('NFC'));
    }
    expect(en['drives.title']).toBe(en['nav.adverts']);
    expect(bn['drives.title']).toBe(bn['nav.adverts']);

    for (const code of REASON_CODES) {
      const key = `drives.reason.${code}`;
      expect(en[key], key).toBeTypeOf('string');
      expect(bn[key], key).toBeTypeOf('string');
      expect(bn[key], key).not.toBe(en[key]);
      expect(bn[key], key).not.toMatch(/[0-9]/);
    }

    expect(checkTranslations(en, bn)).toEqual([]);
  });
});
