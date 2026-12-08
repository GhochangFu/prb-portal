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
});
