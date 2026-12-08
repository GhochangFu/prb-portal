// The password rules (owner answers Q8 and Q13, planner decision P9).
import { describe, expect, it } from 'vitest';
import { PASSWORD_MAX, PASSWORD_MIN, checkPasswordRules, normalizePassword } from '../src/index.js';
import { expectRuleError } from './support/rule-error.js';

const A1 = { name: 'ANANYA MONDAL', mobile: '9876500001', dateOfBirth: '2003-08-14' };
const B1 = 'অনন্যা মণ্ডল'.normalize('NFC');

// The checks of a new password: the length, then the personal data.
function check(password: string, person: typeof A1 = A1): string {
  const normal = normalizePassword(password);
  checkPasswordRules(normal, person);
  return normal;
}

describe('the password rules', () => {
  it('TC-R1-06-44 the length of a password', () => {
    expect(PASSWORD_MIN).toBe(10);
    expect(PASSWORD_MAX).toBe(128);
    // (a)
    expectRuleError(() => normalizePassword('Kx7#mPq2z'), 'password_too_short');
    // (b)
    expect(check('Kx7#mPq2zW')).toBe('Kx7#mPq2zW');
    // (c)
    const long = `${'Kx7#mPq2zW'.repeat(12)}Kx7#mPq2`;
    expect(Array.from(long)).toHaveLength(128);
    expect(check(long)).toBe(long);
    // (d)
    expectRuleError(() => normalizePassword(`${long}W`), 'password_too_long');
    // (e)
    expectRuleError(() => normalizePassword(''), 'password_too_short');
    // (f)
    const bengali = 'কখগঘঙচছজঝঞ';
    expect(Array.from(bengali)).toHaveLength(10);
    expect(check(bengali)).toBe(bengali);
    // (g) 10 code points in NFD, 9 in NFC.
    const nfd = 'Kx7#mPq2e\u0301';
    expect(Array.from(nfd)).toHaveLength(10);
    expect(Array.from(nfd.normalize('NFC'))).toHaveLength(9);
    expectRuleError(() => normalizePassword(nfd), 'password_too_short');

    // The result is the NFC form.
    const composed = 'Kx7#mPq2zé';
    expect(normalizePassword(composed.normalize('NFD'))).toBe(composed.normalize('NFC'));
    // A very long text and a value that is not a string.
    expectRuleError(() => normalizePassword('x'.repeat(5000)), 'password_too_long');
    expectRuleError(() => normalizePassword(undefined), 'password_too_short');
  });

  it('TC-R1-06-45 a password must not hold the name, the mobile number or the date of birth', () => {
    // (a) to (i)
    for (const password of [
      'ananyamondal',
      'Ananya Mondal!!',
      'xxANANYAMONDALxx',
      'pass9876500001',
      'Kantha14082003',
      'Kantha2003-08-14',
      'Kantha14/08/2003',
      'Kantha20030814',
      'Kantha140803',
    ]) {
      expectRuleError(() => check(password), 'password_personal_data');
    }
    // (j) a part of the name only.
    expect(check('Ananya-Kantha-77')).toBe('Ananya-Kantha-77');

    // (k), (l) the Bengali name B1.
    const bengaliPerson = { ...A1, name: B1 };
    expectRuleError(() => check('অনন্যামণ্ডল2026', bengaliPerson), 'password_personal_data');
    expectRuleError(
      () => check('অনন্যা মণ্ডল ২০২৬'.normalize('NFD'), bengaliPerson),
      'password_personal_data',
    );

    // P9: the name rule applies only when the name has 3 letters or more.
    expect(check('Kantha-banana-77', { ...A1, name: 'A' })).toBe('Kantha-banana-77');
    expect(check('Kantha-al-7777', { ...A1, name: 'AL' })).toBe('Kantha-al-7777');
    expectRuleError(
      () => check('Kantha-ali-777', { ...A1, name: 'ALI' }),
      'password_personal_data',
    );

    // An empty mobile number or a bad date of birth gives no empty part: an empty part is in each
    // password, so each password would be refused. The other parts still apply.
    for (const person of [
      { ...A1, mobile: '' },
      { ...A1, dateOfBirth: '' },
      { ...A1, dateOfBirth: '2003' },
      { ...A1, mobile: '', dateOfBirth: '' },
    ]) {
      expect(check('Kantha-nakshi-77', person)).toBe('Kantha-nakshi-77');
      expectRuleError(() => check('ananyamondal', person), 'password_personal_data');
    }
    expectRuleError(
      () => check('pass9876500001', { ...A1, dateOfBirth: '' }),
      'password_personal_data',
    );
    expectRuleError(() => check('Kantha14082003', { ...A1, mobile: '' }), 'password_personal_data');
  });
});
