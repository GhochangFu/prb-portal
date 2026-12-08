// The name rules (owner answer Q7), the login text and the registration number.
import { describe, expect, it } from 'vitest';
import {
  REGISTRATION_NO_PATTERN,
  loginText,
  normalizeName,
  parseLogin,
  registrationNumber,
} from '../src/index.js';
import { expectRuleError } from './support/rule-error.js';

const B1 = 'অনন্যা মণ্ডল'.normalize('NFC');
const B1D = B1.normalize('NFD');

describe('the name', () => {
  it('TC-R1-06-24 the name rules', () => {
    // (a), (b), (f), (g), (h): accepted.
    expect(normalizeName('A')).toBe('A');
    expect(normalizeName('Ab'.repeat(50))).toBe('AB'.repeat(50));
    expect(normalizeName(' ananya   mondal')).toBe('ANANYA MONDAL');
    expect(normalizeName('Sk. Rahaman')).toBe('SK. RAHAMAN');
    expect(normalizeName("D'Souza-Roy")).toBe("D'SOUZA-ROY");

    // (c), (d), (e), (i), (j), (k), (l): refused.
    const refused = [
      'A'.repeat(101),
      '',
      '   ',
      'Ananya2',
      'Ananya\u202EMondal',
      'Ananya অনন্যা',
      "Robert'); DROP TABLE candidate_account;--",
    ];
    for (const name of refused) expectRuleError(() => normalizeName(name), 'invalid_name');

    // Other refused values: not a string, a tab, a Bengali digit, a joiner in a Latin name, no
    // letter.
    for (const value of [
      undefined,
      null,
      42,
      ['A'],
      'Ananya\tMondal',
      'অনন্যা১',
      'Ana\u200Dnya',
      ".-'",
    ]) {
      expectRuleError(() => normalizeName(value), 'invalid_name');
    }

    // NFD gives the NFC bytes.
    expect(Buffer.from(normalizeName(B1D))).toEqual(Buffer.from(B1));
    const shova = 'শোভা';
    expect(shova.normalize('NFD')).not.toBe(shova.normalize('NFC'));
    expect(Buffer.from(normalizeName(shova.normalize('NFD')))).toEqual(
      Buffer.from(shova.normalize('NFC')),
    );

    // A Bengali name keeps U+200D and its letters as given.
    const withJoiner = 'র\u200D্যাব';
    expect(normalizeName(withJoiner)).toBe(withJoiner);
    expect(normalizeName(withJoiner)).toContain('\u200D');

    // A Bengali name of 100 code points is accepted, of 101 refused.
    expect(normalizeName('অ'.repeat(100))).toBe('অ'.repeat(100));
    expectRuleError(() => normalizeName('অ'.repeat(101)), 'invalid_name');
  });

  it('TC-R1-06-24 (login and number) the login text and the registration number', () => {
    expect(parseLogin('+91 98765 00001')).toEqual({ kind: 'mobile', mobile: '9876500001' });
    expect(parseLogin('wbprb26r0000001')).toEqual({
      kind: 'registration_no',
      registrationNo: 'WBPRB26R0000001',
    });
    expect(parseLogin('WBPRB26R0000001')).toEqual({
      kind: 'registration_no',
      registrationNo: 'WBPRB26R0000001',
    });
    for (const value of [
      '',
      'ananya@example.test',
      "' OR '1'='1",
      '৯৮৭৬৫০০০০১',
      undefined,
      9876500001,
      `9876500001${' '.repeat(30)}`,
    ]) {
      expectRuleError(() => parseLogin(value), 'invalid_login');
    }

    expect(loginText({ kind: 'mobile', mobile: '9876500001' })).toBe('9876500001');
    expect(loginText({ kind: 'registration_no', registrationNo: 'WBPRB26R0000001' })).toBe(
      'WBPRB26R0000001',
    );

    expect(REGISTRATION_NO_PATTERN.source).toBe('^WBPRB[0-9]{2}R[0-9]{7}$');
    expect(registrationNumber(new Date('2026-12-31T18:29:59Z'), 1)).toBe('WBPRB26R0000001');
    expect(registrationNumber(new Date('2026-12-31T18:30:00Z'), 1)).toBe('WBPRB27R0000001');
    expect(registrationNumber(new Date('2026-12-31T18:29:59Z'), 9999999)).toBe('WBPRB26R9999999');
    for (const sequence of [10000000, 0, -1, 1.5, Number.NaN]) {
      expect(() => registrationNumber(new Date('2026-12-31T18:29:59Z'), sequence)).toThrow(
        RangeError,
      );
    }
  });
});
