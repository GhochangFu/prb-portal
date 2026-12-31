import {
  checkDateOfBirth as serverDateOfBirth,
  checkPasswordRules,
  normalizeName,
  normalizePassword,
  parseLogin,
} from '@prb/accounts';
import { normalizeRecipient } from '@prb/notify';
import { describe, expect, it } from 'vitest';
import { at } from '../components/account/messages.js';
import {
  checkDateOfBirth,
  checkEmail,
  checkLogin,
  checkMobile,
  checkName,
  checkTypedName,
  checkNewPassword,
  loginPasswordTooLong,
} from '../lib/account-rules.js';

// The result of a server rule: the value, or the code of the error.
function server<T>(rule: () => T): { ok: true; value: T } | { ok: false; code: string } {
  try {
    return { ok: true, value: rule() };
  } catch (error) {
    return { ok: false, code: (error as { code?: string }).code ?? 'unknown' };
  }
}

const N1 = { name: 'Riya Das', mobile: '9876500011', dateOfBirth: '2004-05-20' };

describe('the browser checks of the account screens', () => {
  it('TC-R1-44-06 the name check accepts exactly the values that normalizeName accepts', () => {
    const accepted = [
      'Riya Das',
      '  Riya   Das  ',
      'রিয়া দাস',
      'SK. RAHAMAN',
      "D'Souza",
      'Riya-Das',
      'a'.repeat(100),
      'ক'.repeat(100),
      'রিয়া\u200Cদাস',
    ];
    for (const value of accepted) {
      expect(checkName(value), value).toEqual({ ok: true, value: normalizeName(value) });
    }
    const refused = ['RIYA দাস', 'Riya2', '.', 'a'.repeat(101), 'Riya\u200CDas', '<b>Riya</b>'];
    for (const value of refused) {
      expect(checkName(value), value).toEqual({ ok: false, key: 'account.error.name' });
      expect(server(() => normalizeName(value)).ok, value).toBe(false);
    }
    for (const value of ['', '   ']) {
      expect(checkName(value), value).toEqual({ ok: false, key: 'account.error.nameRequired' });
      expect(server(() => normalizeName(value)).ok, value).toBe(false);
    }
    expect(at('en', 'account.error.name')).toBe(
      'Enter your name in English letters. Use 100 characters or fewer.',
    );
  });

  it('TC-R1-159-09 an English page accepts a name only in English letters', () => {
    expect(checkTypedName('Riya Das', 'en')).toEqual({ ok: true, value: 'RIYA DAS' });
    expect(checkTypedName('রিয়া দাস', 'en')).toEqual({ ok: false, key: 'account.error.name' });
    expect(checkTypedName(' ', 'en')).toEqual({ ok: false, key: 'account.error.nameRequired' });
    expect(checkTypedName('রিয়া দাস', 'bn').ok).toBe(true);
    for (const key of ['account.error.name', 'account.field.name.hint'] as const) {
      expect(at('en', key)).not.toContain('Bengali');
    }
  });

  it('TC-R1-44-07 the date of birth check gives the same result as checkDateOfBirth', () => {
    const before = new Date('2026-12-10T18:29:59Z');
    const after = new Date('2026-12-10T18:30:00Z');
    const cases: [Date, string, boolean][] = [
      [before, '2012-12-10', true],
      [before, '2012-12-11', false],
      [after, '2012-12-11', true],
      [after, '2012-12-12', false],
    ];
    for (const now of [before, after]) {
      cases.push(
        [now, '1900-01-01', true],
        [now, '2004-02-29', true],
        [now, '1899-12-31', false],
        [now, '2005-02-29', false],
        [now, '2004-13-01', false],
        [now, '2004-00-10', false],
      );
    }
    for (const [now, text, ok] of cases) {
      const [year = '', month = '', day = ''] = text.split('-');
      const result = checkDateOfBirth({ day, month, year }, now);
      const label = `${text} ${now.toISOString()}`;
      expect(result, label).toEqual(
        ok ? { ok: true, value: text } : { ok: false, key: 'account.error.dateOfBirth' },
      );
      expect(server(() => serverDateOfBirth(text, now)).ok, label).toBe(ok);
    }
    for (const now of [before, after]) {
      expect(checkDateOfBirth({ day: '', month: '12', year: '2004' }, now)).toEqual({
        ok: false,
        key: 'account.error.dateOfBirth',
      });
      expect(server(() => serverDateOfBirth('2004-12-', now)).ok).toBe(false);
    }
    expect(checkDateOfBirth({ day: '5', month: '2', year: '2004' }, after)).toEqual({
      ok: true,
      value: '2004-02-05',
    });
    expect(checkDateOfBirth({ day: '০৫', month: '০২', year: '২০০৪' }, after)).toEqual({
      ok: true,
      value: '2004-02-05',
    });
    expect(checkDateOfBirth({ day: '', month: '', year: '' }, after)).toEqual({
      ok: false,
      key: 'account.error.dateOfBirthRequired',
    });
    expect(at('en', 'account.error.dateOfBirth')).toBe(
      'Enter a real date of birth. You must be 14 years or older.',
    );
  });

  it("TC-R1-44-08 the mobile check gives the same result as normalizeRecipient('sms')", () => {
    const accepted = ['9876500011', '98765 00011', '98765-00011', '+919876500011', '09876500011'];
    for (const value of accepted) {
      expect(checkMobile(value), value).toEqual({ ok: true, value: '9876500011' });
      expect(normalizeRecipient('sms', value), value).toBe('9876500011');
    }
    const refused = ['987650001', '98765000111', '5876500011', '', '9'.repeat(21)];
    for (const value of refused) {
      expect(checkMobile(value), value).toEqual({ ok: false, key: 'account.error.mobile' });
      expect(server(() => normalizeRecipient('sms', value)).ok, value).toBe(false);
    }
    // The server refuses the Bengali digits; the screen sends the ASCII form.
    expect(checkMobile('৯৮৭৬৫০০০১১')).toEqual({ ok: true, value: '9876500011' });
    expect(at('en', 'account.error.mobile')).toBe(
      'Enter your mobile number as 10 digits, like 9876543210',
    );
  });

  it("TC-R1-44-09 the email check gives the same result as normalizeRecipient('email')", () => {
    const local64 = `${'a'.repeat(64)}@example.test`;
    const local65 = `${'a'.repeat(65)}@example.test`;
    // 254 and 255 characters: a local part of 60, @, and labels of 63 characters.
    const domain = (size: number): string => {
      const labels: string[] = [];
      let rest = size;
      while (rest > 0) {
        const length = Math.min(63, rest);
        labels.push('b'.repeat(length));
        rest -= length + 1;
      }
      return labels.join('.');
    };
    const address254 = `${'a'.repeat(60)}@${domain(254 - 61)}`;
    const address255 = `${'a'.repeat(60)}@${domain(255 - 61)}`;
    expect(address254).toHaveLength(254);
    expect(address255).toHaveLength(255);
    const accepted: [string, string][] = [
      ['riya.das@example.test', 'riya.das@example.test'],
      ['  Riya.Das@Example.TEST ', 'riya.das@example.test'],
      ["o'brien@example.test", "o'brien@example.test"],
      [local64, local64],
      [address254, address254],
    ];
    for (const [value, normal] of accepted) {
      expect(checkEmail(value), value).toEqual({ ok: true, value: normal });
      expect(normalizeRecipient('email', value), value).toBe(normal);
    }
    const refused = [
      'riya@example',
      'riya@-example.test',
      'riya.example.test',
      local65,
      address255,
      "o'brien+<b>x</b>@example.test",
    ];
    for (const value of refused) {
      expect(checkEmail(value), value).toEqual({ ok: false, key: 'account.error.email' });
      expect(server(() => normalizeRecipient('email', value)).ok, value).toBe(false);
    }
    expect(checkEmail('')).toEqual({ ok: false, key: 'account.error.emailRequired' });
    expect(server(() => normalizeRecipient('email', '')).ok).toBe(false);
    expect(at('en', 'account.error.email')).toBe('Enter your email ID, like name@example.com');
    expect(at('en', 'account.error.emailRequired')).toBe('Enter your email ID');
  });

  it('TC-R1-44-10 the password check gives the same result as normalizePassword and checkPasswordRules', () => {
    const person = { ...N1, name: normalizeName(N1.name) };
    const serverCode = (password: string, withPerson: boolean): string | null => {
      const result = server(() => {
        const normal = normalizePassword(password);
        if (withPerson) checkPasswordRules(normal, person);
        return normal;
      });
      return result.ok ? null : result.code;
    };
    const KEY: Record<string, string> = {
      password_too_short: 'account.error.passwordTooShort',
      password_too_long: 'account.error.passwordTooLong',
      password_personal_data: 'account.error.passwordPersonalData',
    };
    const registration: [string, string | null][] = [
      ['Abcdefgh1', 'password_too_short'],
      ['Abcdefgh12', null],
      ['a'.repeat(128), null],
      ['a'.repeat(129), 'password_too_long'],
      ['নীল-আকাশ-২০২৭-ঘর', null],
      ['Abcdefgh\u09DF', null], // 9 code points as typed, 10 in NFC
      ['Abcdefghie\u0301', null], // 11 code points as typed, 10 in NFC
      ['riya-das-pass', 'password_personal_data'],
      ['pw9876500011x', 'password_personal_data'],
      ['x20040520y', 'password_personal_data'],
      ['x20052004y', 'password_personal_data'],
      ['x200504y', 'password_too_short'],
      ['x200504y-abc', 'password_personal_data'],
    ];
    for (const [value, code] of registration) {
      expect(serverCode(value, true), value).toBe(code);
      expect(checkNewPassword(value, value, N1), value).toEqual(
        code === null ? { ok: true, value } : { ok: false, field: 'password', key: KEY[code] },
      );
    }
    expect(checkNewPassword('Kantha-Stitch-2027', 'Kantha-Stitch-2028', N1)).toEqual({
      ok: false,
      field: 'confirm',
      key: 'account.error.passwordMismatch',
    });
    // The reset: only the length.
    const reset: [string, string | null][] = [
      ['riya-das-pass', null],
      ['Abcdefgh1', 'password_too_short'],
      ['a'.repeat(129), 'password_too_long'],
    ];
    for (const [value, code] of reset) {
      expect(serverCode(value, false), value).toBe(code);
      expect(checkNewPassword(value, value), value).toEqual(
        code === null ? { ok: true, value } : { ok: false, field: 'password', key: KEY[code] },
      );
    }
  });

  it('TC-R1-44-11 the log-in check gives the same result as parseLogin', () => {
    for (const value of ['9876500001', '+91 98765 00001', 'WBPRB26R0000001', 'wbprb26r0000001']) {
      expect(checkLogin(value), value).toEqual({ ok: true, value });
      expect(server(() => parseLogin(value)).ok, value).toBe(true);
    }
    for (const value of ['WBPRB26R000001', '12345', '9'.repeat(31), '৯৮৭৬৫০০০০১']) {
      expect(checkLogin(value), value).toEqual({ ok: false, key: 'account.error.login' });
      expect(server(() => parseLogin(value)).ok, value).toBe(false);
    }
    expect(checkLogin('')).toEqual({ ok: false, key: 'account.error.loginRequired' });
    expect(server(() => parseLogin('')).ok).toBe(false);
    expect(at('en', 'account.error.login')).toBe(
      'Enter your 10-digit mobile number or your registration number, like WBPRB26R0412887',
    );
    expect(at('en', 'account.error.loginRequired')).toBe(
      'Enter your mobile number or registration number',
    );
  });

  it('TC-R1-44-43 (rule) a log-in password of 129 code points is too long', () => {
    expect(loginPasswordTooLong('a'.repeat(129))).toBe(true);
    expect(loginPasswordTooLong('a'.repeat(128))).toBe(false);
    // The count is in NFC: 129 units that are 128 code points in NFC.
    expect(loginPasswordTooLong(`${'a'.repeat(127)}e\u0301`)).toBe(false);
  });
});
