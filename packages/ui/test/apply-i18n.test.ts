// The texts of the application form (R1-14 Task 4): the keys apply.* in en.json and bn.json.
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

/** The English text of each new key (the table of Task 4 of the item plan). */
const NEW_KEYS: Readonly<Record<string, string>> = {
  'apply.start.title': 'Start your application',
  'apply.start.lead':
    'We fill the form from your profile. Then you answer the questions of this advertisement.',
  'apply.start.button': 'Start application',
  'apply.start.failed': 'We could not start the application. Try again.',
  'apply.notOpen': 'This drive is not open for applications.',
  'apply.closed': 'Applications for this drive closed on {date}.',
  'apply.fromProfile': 'From your profile.',
  'apply.editProfile': 'Edit profile',
  'apply.saveContinue': 'Save and continue',
  'apply.savedAt': 'Draft saved at {time}',
  'apply.changed': 'Your application changed in another window. We loaded the latest answers.',
  'apply.failed': 'We could not save this step. Try again.',
  'apply.allSaved': 'You saved each step. You can change your answers until the last date.',
  'apply.steps': 'Steps of the application',
  'apply.yes': 'Yes',
  'apply.no': 'No',
  'apply.select': 'Select',
  'apply.eligibility.title': 'Eligibility check',
  'apply.rule.min_service': 'Service: {years} years or more',
  'apply.rule.min_age_after_service': 'Age minus the years of service: {years} years or more',
  'apply.error.required.enter': 'Enter "{label}".',
  'apply.error.required.select': 'Select an answer for "{label}".',
  'apply.error.range': 'Enter a number from {min} to {max} for "{label}".',
  'apply.error.too_many_decimals.whole': 'Enter a whole number for "{label}".',
  'apply.error.too_many_decimals': 'Enter "{label}" with {decimals} decimal places or fewer.',
  'apply.error.wrong_type.number': 'Enter a number for "{label}".',
  'apply.error.wrong_type.date': 'Enter the day, the month and the year of "{label}".',
  'apply.error.wrong_type.select': 'Select one of the answers for "{label}".',
  'apply.error.wrong_type.text': 'Enter text for "{label}".',
  'apply.error.not_in_list': 'Select one of the answers for "{label}".',
  'apply.error.too_long': 'Enter {max} characters or fewer for "{label}".',
  'apply.error.format': 'Remove the characters that are not allowed from "{label}".',
  'apply.error.format.name_bn': 'Use only Bengali letters for "{label}".',
  'apply.error.format.name_en': 'Use only English letters for "{label}".',
  'apply.error.format.mobile_in': 'Enter a 10-digit mobile number for "{label}".',
  'apply.error.format.pin_in': 'Enter a 6-digit PIN code for "{label}".',
  'apply.error.format.email': 'Enter an e-mail address for "{label}".',
  'apply.error.invalid_date': 'Enter a real date for "{label}".',
  'apply.error.from_profile': '"{label}" comes from your profile. To change it, edit your profile.',
  'apply.error.unknown_field': '"{label}" is not a field of this step. Load the page again.',
  'apply.error.too_large': 'This step has too many answers. Load the page again.',
  'apply.error.cross_field.gt.date': '"{left}" must be after "{right}".',
  'apply.error.cross_field.gte.date': '"{left}" must be on or after "{right}".',
  'apply.error.cross_field.lt.date': '"{left}" must be before "{right}".',
  'apply.error.cross_field.lte.date': '"{left}" must be on or before "{right}".',
  'apply.error.cross_field.gt.number': '"{left}" must be more than "{right}".',
  'apply.error.cross_field.gte.number': '"{left}" must be the same as "{right}" or more.',
  'apply.error.cross_field.lt.number': '"{left}" must be less than "{right}".',
  'apply.error.cross_field.lte.number': '"{left}" must be the same as "{right}" or less.',
  'apply.error.cross_field.gte.number.offset': '"{left}" must be {offset} or more above "{right}".',
  'apply.error.cross_field.gt.number.offset':
    '"{left}" must be more than {offset} above "{right}".',
  'apply.error.cross_field.other': 'Check "{left}" against "{right}".',
};

function placeholdersOf(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
}

describe('application form texts', () => {
  it('TC-R1-14-49 (i18n keys) each key apply.* is in en.json and bn.json, with the English text of the plan and a Bengali draft', () => {
    expect(Object.keys(NEW_KEYS)).toHaveLength(52);
    for (const [key, text] of Object.entries(NEW_KEYS)) {
      expect(en[key], key).toBe(text);
      const bnText = bn[key];
      expect(bnText, key).toBeTypeOf('string');
      expect(bnText?.trim(), key).not.toBe('');
      expect(bnText, key).toBe(bnText?.normalize('NFC'));
      expect(bnText, key).not.toBe(text);
      expect(placeholdersOf(bnText ?? ''), key).toEqual(placeholdersOf(text));
      expect(bnText, key).not.toMatch(/[0-9]/);
      for (const value of [text, bnText ?? '']) {
        expect(value, key).not.toMatch(/invalid|sorry/i);
      }
    }
    expect(checkTranslations(en, bn)).toEqual([]);
  });
});
