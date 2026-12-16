import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATEGORIES, GENDERS } from '@prb/profile/rules';
import { CATEGORY_KEYS, errorKey } from '../components/profile/messages.js';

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
      ['stateCode', ['required', 'master_unknown', 'master_inactive']],
      ['districtCode', ['required', 'not_allowed', 'master_unknown', 'master_inactive']],
      ['districtName', [...TEXT_CODES, 'not_allowed']],
      [
        'policeStationCode',
        ['required', 'not_allowed', 'master_unknown', 'master_inactive', 'master_mismatch'],
      ],
      ['policeStationName', [...TEXT_CODES, 'not_allowed']],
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
      'Select a police station of the chosen district',
    );
    expect(text('permanent.stateCode', 'required')).toBe('Select your state');
    expect(text('permanent.districtName', 'required')).toBe('Enter your district');
    expect(text('permanent.policeStationName', 'required')).toBe('Enter your police station');
    expect(text('permanent.districtCode', 'not_allowed')).toBe(
      'This field is not used for the state that you selected',
    );
    // The path of the address form has no subdivision field.
    expect(errorKey('address', 'permanent.subdivisionCode', 'required')).toBe(GENERIC);
    expect(text('permanent.districtCode', 'master_inactive')).toBe(
      'This district is not in the list now. Select another one.',
    );
    expect(text('permanent.districtCode', 'master_unknown')).toBe(
      text('permanent.districtCode', 'master_inactive'),
    );
  });

  it('TC-R1-12-82 the category, gender, state and Aadhaar texts are in en and bn', () => {
    expect(CATEGORIES).toStrictEqual(['UR', 'SC', 'ST', 'OBC', 'EWS']);
    expect(GENDERS).toStrictEqual(['male', 'female', 'transgender']);
    expect(Object.keys(CATEGORY_KEYS)).toStrictEqual(['UR', 'SC', 'ST', 'OBC', 'EWS']);
    const english: Record<string, string> = {
      UR: 'Unreserved (UR)',
      SC: 'Scheduled Caste (SC)',
      ST: 'Scheduled Tribe (ST)',
      OBC: 'Other Backward Classes (OBC)',
      EWS: 'Economically Weaker Sections (EWS)',
    };
    for (const code of CATEGORIES) {
      expect(CATEGORY_KEYS[code], code).toBe(`profile.category.${code}`);
      expect(en[`profile.category.${code}`], code).toBe(english[code]);
      const bengali = bn[`profile.category.${code}`] ?? '';
      expect(bengali, code).toBe(bengali.normalize('NFC'));
      expect(bengali, code).toMatch(/[\u0980-\u09FF]/u);
    }
    expect(bn['profile.category.OBC']).toBe('অন্যান্য অনগ্রসর শ্রেণি (ওবিসি)');
    expect(bn['profile.category.EWS']).toBe('আর্থিকভাবে দুর্বল শ্রেণি (ইডব্লিউএস)');
    expect(bn['profile.gender.transgender']).toBe('রূপান্তরকামী');
    for (const messages of [en, bn]) {
      for (const key of Object.keys(messages)) {
        expect(key.startsWith('profile.category.OBC-'), key).toBe(false);
        expect(key.toLowerCase(), key).not.toContain('subdivision');
      }
    }
    for (const key of [
      'profile.aadhaar.unreadable',
      'profile.aadhaar.enterAgain',
      'profile.field.state',
    ]) {
      expect(en[key], key).toBeTruthy();
      expect(bn[key], key).toMatch(/[\u0980-\u09FF]/u);
      expect(bn[key], key).toBe(bn[key]?.normalize('NFC'));
    }
    expect(en['profile.aadhaar.unreadable']).toBe(
      'We cannot read your Aadhaar number. Enter it again.',
    );
    expect(en['profile.aadhaar.enterAgain']).toBe('Enter it again');
    expect(en['profile.field.state']).toBe('State');
    expect(en['profile.select.state']).toBe('Select state');

    // The pairs of field and code of TC-R1-12-84, TC-R1-12-87 and TC-R1-12-89.
    const pairs: [section: string, path: string, codes: string[]][] = [
      ['address', 'permanent.districtCode', ['not_allowed', 'required']],
      [
        'address',
        'permanent.policeStationCode',
        ['not_allowed', 'required', 'master_mismatch', 'master_inactive'],
      ],
      [
        'address',
        'communication.districtName',
        ['required', 'too_long', 'not_allowed', 'invalid_character'],
      ],
      ['address', 'communication.policeStationName', ['required', 'too_long', 'not_allowed']],
      ['address', 'permanent.stateCode', ['required', 'master_unknown', 'master_inactive']],
      ['address', 'permanent.pinCode', ['pin_invalid']],
      ['personal', 'fatherName', ['name_invalid']],
      ['personal', 'motherName', ['name_invalid']],
      ['address', 'permanent.line', ['invalid_character']],
      ['address', 'permanent.postOffice', ['invalid_character']],
      ['address', 'permanent.railwayStation', ['invalid_character']],
      ['education', 'items.0.board', ['invalid_character']],
      ['education', 'items.0.rollNumber', ['invalid_character']],
    ];
    for (const [section, path, codes] of pairs) {
      for (const code of codes) {
        const key = errorKey(section, path, code);
        const name = `${section} ${path} ${code}`;
        expect(key, name).not.toBe(GENERIC);
        expect(en[key], name).toBeTruthy();
        expect(bn[key], name).toBeTruthy();
      }
    }
  });

  it('TC-R1-61-85 the error texts of the new fields', () => {
    const pairs: [section: string, path: string, codes: string[]][] = [
      ['personal', 'maritalStatus', ['required', 'value_not_allowed']],
      ['personal', 'husbandName', [...NAME_CODES, 'not_allowed']],
      ['personal', 'religion', ['value_not_allowed']],
      ['personal', 'religionOther', [...TEXT_CODES, 'not_allowed']],
      ['personal', 'community', ['value_not_allowed', 'community_category']],
      ['address', 'confirmPermanentStateCode', ['required', 'confirm_mismatch']],
      ['education', 'items.1.marks', ['required', 'marks_out_of_range', 'too_many_decimals']],
      ['education', 'items.0.grade', TEXT_CODES],
    ];
    for (const [section, path, codes] of pairs) {
      for (const code of codes) {
        const key = errorKey(section, path, code);
        const name = `${section} ${path} ${code}`;
        const field = path.split('.').at(-1) ?? '';
        expect(key, name).toBe(`profile.error.${field}.${code}`);
        expect(en[key], name).toBeTruthy();
        expect(bn[key], name).toMatch(/[\u0980-\u09FF]/u);
      }
    }
    const text = (section: string, path: string, code: string): string | undefined =>
      en[errorKey(section, path, code)];
    expect(text('personal', 'community', 'community_category')).toBe(
      'Rajbansi is allowed only with the category Scheduled Caste (SC). Clear the community, or select SC.',
    );
    expect(text('address', 'confirmPermanentStateCode', 'confirm_mismatch')).toBe(
      'Select the same state as your state of permanent residence',
    );
    expect(text('education', 'items.0.marks', 'required')).toBe(
      'Enter the percentage of marks or the grade',
    );
    expect(text('education', 'items.0.marks', 'marks_out_of_range')).toBe(
      'Enter the percentage of marks from 0 to 100',
    );
    // A code with no key gives the general key, never the code.
    expect(errorKey('personal', 'community', 'no_such_code')).toBe(GENERIC);
  });

  it('TC-R1-12-69 (texts) the notice of a list that does not load is in en and bn', () => {
    expect(en['profile.mastersFailed']).toBe('We could not load the list. Reload the page.');
    expect(bn['profile.mastersFailed']).toBeTruthy();
    expect(bn['profile.mastersFailed']).not.toMatch(/[A-Za-z]/);
  });
});
