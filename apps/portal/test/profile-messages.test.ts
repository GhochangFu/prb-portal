import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { errorKey } from '../components/profile/messages.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const url = new URL(`../../../packages/ui/i18n/${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');
const GENERIC = 'profile.error.generic';
const NAME_CODES = ['required', 'too_long', 'name_invalid', 'name_mixed_script'];
const CHOICE_CODES = ['required', 'value_not_allowed'];
const TEXT_CODES = ['required', 'too_long', 'invalid_character'];

// Each path of the 3 forms and each code that the rules of @prb/profile/rules can give for it.
const PAIRS: [section: string, path: string, codes: string[]][] = [
  ['personal', 'fatherName', NAME_CODES],
  ['personal', 'motherName', NAME_CODES],
  ['personal', 'gender', CHOICE_CODES],
  ['personal', 'category', CHOICE_CODES],
  ['education', 'items', ['too_many']],
  ['education', 'items.0.level', [...CHOICE_CODES, 'duplicate']],
  ['education', 'items.3.board', TEXT_CODES],
  ['education', 'items.9.year', ['year_out_of_range']],
  ['education', 'items.1.rollNumber', TEXT_CODES],
  ['languages', 'items', ['too_many']],
  ['languages', 'items.1.language', [...CHOICE_CODES, 'duplicate']],
  ['languages', 'items.0.ability', CHOICE_CODES],
];

describe('the error texts of the profile forms', () => {
  it('TC-R1-12-67 (texts) each field code of the 3 forms has a text in en and bn', () => {
    expect(en[GENERIC]).toBe('Check this field');
    expect(bn[GENERIC]).toBeTruthy();
    for (const [section, path, codes] of PAIRS) {
      for (const code of codes) {
        const key = errorKey(section, path, code);
        const name = `${section} ${path} ${code}`;
        expect(key, name).not.toBe(GENERIC);
        expect(key, name).toMatch(/^profile\.error\./);
        expect(en[key], name).toBeTruthy();
        expect(bn[key], name).toBeTruthy();
      }
    }
    expect(en[errorKey('personal', 'fatherName', 'required')]).toBe("Enter your father's name");
    expect(en[errorKey('personal', 'gender', 'required')]).toBe('Select your gender');
    expect(en[errorKey('personal', 'category', 'required')]).toBe('Select your category');
    // The item number does not change the key.
    expect(errorKey('education', 'items.0.board', 'required')).toBe(
      errorKey('education', 'items.7.board', 'required'),
    );
    // An unknown pair gives the general key.
    expect(errorKey('personal', 'fatherName', 'pin_invalid')).toBe(GENERIC);
    expect(errorKey('personal', 'unknown', 'required')).toBe(GENERIC);
  });

  it('TC-R1-12-68 (texts) each field code of the address form has a text in en and bn', () => {
    const pairs: [path: string, codes: string[]][] = [
      ['line', TEXT_CODES],
      ['postOffice', TEXT_CODES],
      ['railwayStation', TEXT_CODES],
      ['pinCode', ['required', 'pin_invalid']],
      ['districtCode', ['required', 'master_unknown', 'master_inactive']],
      ['subdivisionCode', ['required', 'master_unknown', 'master_inactive', 'master_mismatch']],
      ['policeStationCode', ['required', 'master_unknown', 'master_inactive', 'master_mismatch']],
    ];
    for (const prefix of ['permanent', 'communication']) {
      for (const [field, codes] of pairs) {
        for (const code of codes) {
          const key = errorKey('address', `${prefix}.${field}`, code);
          const name = `${prefix}.${field} ${code}`;
          expect(key, name).not.toBe(GENERIC);
          expect(en[key], name).toBeTruthy();
          expect(bn[key], name).toBeTruthy();
        }
      }
    }
    const text = (path: string, code: string): string | undefined =>
      en[errorKey('address', path, code)];
    expect(text('permanent.policeStationCode', 'required')).toBe('Select your police station');
    expect(text('permanent.pinCode', 'pin_invalid')).toBe(
      'Enter the PIN code as 6 digits, like 713303',
    );
    expect(text('permanent.pinCode', 'required')).toBe(text('permanent.pinCode', 'pin_invalid'));
    expect(text('permanent.policeStationCode', 'master_mismatch')).toBe(
      'Select a police station of the chosen subdivision',
    );
    expect(text('permanent.subdivisionCode', 'master_mismatch')).toBe(
      'Select a subdivision of the chosen district',
    );
    expect(text('permanent.districtCode', 'master_inactive')).toBe(
      'This district is not in the list now. Select another one.',
    );
    expect(text('permanent.districtCode', 'master_unknown')).toBe(
      text('permanent.districtCode', 'master_inactive'),
    );
  });

  it('TC-R1-12-69 (texts) the notice of a list that does not load is in en and bn', () => {
    expect(en['profile.mastersFailed']).toBe('We could not load the list. Reload the page.');
    expect(bn['profile.mastersFailed']).toBeTruthy();
    expect(bn['profile.mastersFailed']).not.toMatch(/[A-Za-z]/);
  });
});
