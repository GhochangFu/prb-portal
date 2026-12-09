// The rules of a staff account (e-mail, name, password), the recovery codes and the first
// password. Each value is made at run time.
import { createHmac, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  FIRST_PASSWORD_ALPHABET,
  RECOVERY_CODE_COUNT,
  STAFF_EMAIL_MAX,
  STAFF_NAME_MAX,
  STAFF_PASSWORD_MAX,
  STAFF_PASSWORD_MIN,
  StaffRuleError,
  checkStaffPassword,
  maskStaffEmail,
  newFirstPassword,
  newRecoveryCodes,
  normalizeRecoveryCode,
  normalizeStaffEmail,
  normalizeStaffName,
  recoveryCodeHash,
  recoveryCodeKey,
} from '../src/index.js';
import type { StaffRuleCode } from '../src/index.js';

const PU4 = { email: 'pu4@prb.example.test', name: 'Ritu Mondal' };
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function expectRule(action: () => unknown, code: StaffRuleCode): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(StaffRuleError);
  expect((caught as StaffRuleError).code).toBe(code);
  expect((caught as StaffRuleError).message).toBe(code);
}

// A text of `length` hex characters (no letter of PU4 and no word of its name).
function hex(length: number): string {
  return randomBytes(length).toString('hex').slice(0, length);
}

// An e-mail of exactly `length` characters.
function emailOf(length: number): string {
  const local = 'a'.repeat(64);
  return `${local}@${'b'.repeat(length - local.length - 1 - '.test'.length)}.test`;
}

describe('the staff rules', () => {
  it('TC-R1-07-14 (rules) the e-mail and the name rules: 254 and 255 characters, 200 and 201 code points, NFC', () => {
    expect(STAFF_EMAIL_MAX).toBe(254);
    expect(STAFF_NAME_MAX).toBe(200);
    const e254 = emailOf(254);
    expect(e254).toHaveLength(254);
    expect(normalizeStaffEmail(e254)).toBe(e254);
    expectRule(() => normalizeStaffEmail(emailOf(255)), 'invalid_email');
    expectRule(() => normalizeStaffEmail(`${'a'.repeat(65)}@prb.example.test`), 'invalid_email');
    for (const bad of ['', 'not-an-email', '@prb.example.test', 'sa1@localhost', 'sa1@@x.test']) {
      expectRule(() => normalizeStaffEmail(bad), 'invalid_email');
    }

    // 200 code points (each Bengali letter is 1 code point, an emoji is 2 UTF-16 units).
    const n200 = 'অ'.repeat(199) + '😀';
    expect(normalizeStaffName(n200)).toBe(n200);
    expectRule(() => normalizeStaffName(`${n200}অ`), 'invalid_name');
    expect(normalizeStaffName('R'.repeat(200))).toBe('R'.repeat(200));
    expectRule(() => normalizeStaffName('R'.repeat(201)), 'invalid_name');

    // A Bengali name in NFD is stored in NFC, with no white space at the 2 ends.
    const bengali = 'অনন্যা শোভা মণ্ডল';
    const nfd = bengali.normalize('NFD');
    expect(nfd).not.toBe(bengali.normalize('NFC'));
    expect(normalizeStaffName(`  ${nfd} `)).toBe(bengali.normalize('NFC'));
    expect(normalizeStaffName(' Ritu Mondal ')).toBe('Ritu Mondal');
    for (const bad of ['', '   ', 'Ritu\u0007Mondal', 'Ritu\nMondal', 'Ritu\u007fMondal']) {
      expectRule(() => normalizeStaffName(bad), 'invalid_name');
    }
  });

  it('TC-R1-07-24 (rules) an e-mail with a quote or a space is refused', () => {
    for (const bad of [
      "' OR 1=1--@x.test",
      "sa1@prb.example.test' --",
      'sa 1@prb.example.test',
      'sa1@prb.example.test;',
      'sa1"@prb.example.test',
    ]) {
      expectRule(() => normalizeStaffEmail(bad), 'invalid_email');
    }
  });

  it('TC-R1-07-19 (rules) the normal form of an e-mail and its mask', () => {
    expect(normalizeStaffEmail(' SA1@PRB.Example.Test')).toBe('sa1@prb.example.test');
    expect(normalizeStaffEmail('\tpu.4+x@prb.example.test\n')).toBe('pu.4+x@prb.example.test');
    expect(maskStaffEmail('sa1@prb.example.test')).toBe('sa***@prb.example.test');
    expect(maskStaffEmail('a@prb.example.test')).toBe('a***@prb.example.test');
  });

  it('TC-R1-07-84 (rules) the password rules: 11, 12, 256 and 257 code points, personal data', () => {
    expect(STAFF_PASSWORD_MIN).toBe(12);
    expect(STAFF_PASSWORD_MAX).toBe(256);
    // 11 code points in 12 UTF-16 units: too short.
    expectRule(() => {
      checkStaffPassword(`${hex(10)}😀`, PU4);
    }, 'password_too_short');
    expectRule(() => {
      checkStaffPassword(hex(11), PU4);
    }, 'password_too_short');
    expect(() => {
      checkStaffPassword(hex(12), PU4);
    }).not.toThrow();
    // 256 code points in 257 UTF-16 units: accepted.
    expect(() => {
      checkStaffPassword(`${hex(255)}😀`, PU4);
    }).not.toThrow();
    expectRule(() => {
      checkStaffPassword(hex(257), PU4);
    }, 'password_too_long');

    // The local part of the e-mail and each word of the name, with no case.
    expectRule(() => {
      checkStaffPassword(`${hex(10)}pu4${hex(4)}`, PU4);
    }, 'password_personal_data');
    expectRule(() => {
      checkStaffPassword(`${hex(10)}PU4${hex(4)}`, PU4);
    }, 'password_personal_data');
    expectRule(() => {
      checkStaffPassword(`${hex(6)}mONDAL${hex(6)}`, PU4);
    }, 'password_personal_data');
    expectRule(() => {
      checkStaffPassword(`Ritu${hex(12)}`, PU4);
    }, 'password_personal_data');
    // A text of fewer than 3 characters is not personal data.
    const short = { email: 'ab@prb.example.test', name: 'Al Bo' };
    expect(() => {
      checkStaffPassword(`ab${hex(6)}al${hex(4)}bo`, short);
    }).not.toThrow();
    expect(() => {
      checkStaffPassword(`${hex(12)}prb`, PU4);
    }).not.toThrow();
  });

  it('TC-R1-07-44 (codes) 10 recovery codes, the normal form, and a hash for each account', () => {
    expect(RECOVERY_CODE_COUNT).toBe(10);
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    const form = new RegExp(`^[${CROCKFORD}]{4}-[${CROCKFORD}]{4}-[${CROCKFORD}]{4}$`);
    for (const code of codes) expect(code).toMatch(form);
    expect(newRecoveryCodes()).not.toEqual(codes);

    const [R1 = '', R2 = ''] = codes;
    const normal = R1.replaceAll('-', '');
    expect(normalizeRecoveryCode(R1)).toBe(normal);
    expect(normalizeRecoveryCode(R1.toLowerCase().replaceAll('-', ''))).toBe(normal);
    expect(normalizeRecoveryCode(` ${R1.toLowerCase()} `)).toBe(normal);
    expect(normalizeRecoveryCode('ilo0-ILO0-abcd')).toBe('11001100ABCD');
    for (const bad of [
      '',
      'ABCD-EFGH-JKM',
      'ABCD-EFGH-JKMNP',
      'ABCD-EFGH-JKMU',
      'ABCD_EFGH_JKMN',
    ]) {
      expect(normalizeRecoveryCode(bad)).toBeUndefined();
    }

    const totpKey = randomBytes(32);
    const key = recoveryCodeKey(totpKey);
    expect(key).toEqual(
      Buffer.from(hkdfSync('sha256', totpKey, '', 'prb-staff/recovery-code/v1', 32)),
    );
    const accountId = randomUUID();
    const hash = recoveryCodeHash(key, accountId, normal);
    expect(hash).toBe(createHmac('sha256', key).update(`${accountId}:${normal}`).digest('hex'));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    // Lower case with no dashes gives the same hash; another account gives another hash.
    const lower = normalizeRecoveryCode(R1.toLowerCase().replaceAll('-', '')) ?? '';
    expect(recoveryCodeHash(key, accountId, lower)).toBe(hash);
    expect(recoveryCodeHash(key, randomUUID(), normal)).not.toBe(hash);
    expect(recoveryCodeHash(key, accountId, R2.replaceAll('-', ''))).not.toBe(hash);
    expect(recoveryCodeHash(recoveryCodeKey(randomBytes(32)), accountId, normal)).not.toBe(hash);
  });

  it('TC-R1-07-15 (first password) 20 characters of the alphabet, 2 calls differ', () => {
    expect(FIRST_PASSWORD_ALPHABET).toBe(
      'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789',
    );
    // 24 + 25 + 8 characters (the plan text says 56, but its alphabet has 57).
    expect(FIRST_PASSWORD_ALPHABET).toHaveLength(57);
    const first = newFirstPassword();
    const second = newFirstPassword();
    expect(first).not.toBe(second);
    const form = /^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789]{20}$/;
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const password = newFirstPassword();
      expect(password).toMatch(form);
      for (const char of password) seen.add(char);
    }
    // 4000 characters: each character of the alphabet comes at least 1 time.
    expect(seen.size).toBe(57);
    // A first password obeys the password rules.
    const plain = { email: 'x@prb.example.test', name: 'X' };
    expect(() => {
      checkStaffPassword(first, plain);
    }).not.toThrow();
  });
});
