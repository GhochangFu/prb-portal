import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations, formatNumber, loadSiteSettings } from '@prb/ui';
import {
  accountErrorKey,
  accountErrorMessage,
  at,
  type AccountMessageKey,
} from '../components/account/messages.js';
import type { AccountErrorCode, ApiFailure, ErrorContext } from '../lib/account-api.types.js';
import { formatWait } from '../lib/account-format.js';
import { helpdeskContact } from '../lib/helpdesk-contact.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const url = new URL(`../i18n/account.${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');

function code(status: number, c: AccountErrorCode, retryAfter: string | null = null): ApiFailure {
  return { ok: false, kind: 'code', status, code: c, retryAfter };
}

const UNAVAILABLE: ApiFailure = { ok: false, kind: 'unavailable' };
const BOT_FAILED: ApiFailure = { ok: false, kind: 'bot_check_failed' };

interface Row {
  key: AccountMessageKey;
  english: string;
  // A failed call; no failure: a text of a browser check or a status (at(lang, key)).
  call?: { context: ErrorContext; failure: ApiFailure; triesLeft?: number };
}

// The table MSG of the test-case file (with A1: the 3 keys with "Try again later.").
const MSG: Row[] = [
  {
    key: 'account.error.loginFailed',
    english:
      'The mobile number, registration number or password is wrong. Check them and try again.',
    call: { context: 'login', failure: code(401, 'unauthorized') },
  },
  {
    key: 'account.error.loginLocked',
    english: 'Too many wrong tries. Try again in 15 minutes.',
    call: { context: 'login', failure: code(429, 'too_many_requests', '900') },
  },
  {
    key: 'account.error.loginLockedLater',
    english: 'Too many wrong tries. Try again later.',
    call: { context: 'login', failure: code(429, 'too_many_requests') },
  },
  {
    key: 'account.error.staffLocked',
    english: 'You cannot log in to this account now. Contact the WBPRB helpdesk.',
    call: { context: 'login', failure: code(403, 'account_staff_locked') },
  },
  {
    key: 'account.error.otpWrongSms',
    english: 'The code is wrong or expired. Check the SMS and try again. Tries left: 4.',
    call: { context: 'otpVerifySms', failure: code(422, 'otp_invalid'), triesLeft: 4 },
  },
  {
    key: 'account.error.otpWrongEmail',
    english: 'The code is wrong or expired. Check the email and try again. Tries left: 4.',
    call: { context: 'otpVerifyEmail', failure: code(422, 'otp_invalid'), triesLeft: 4 },
  },
  {
    key: 'account.error.otpNoTries',
    english: 'You have no tries left for this code. Get a new code.',
    call: { context: 'otpVerifySms', failure: code(422, 'otp_invalid'), triesLeft: 0 },
  },
  { key: 'account.error.otpExpired', english: 'This code has expired. Get a new code.' },
  {
    key: 'account.error.otpSendLimit',
    english: 'You asked for too many codes. Try again in 15 minutes.',
    call: { context: 'otpRequest', failure: code(429, 'too_many_requests', '900') },
  },
  {
    key: 'account.error.otpSendLimitLater',
    english: 'You asked for too many codes. Try again later.',
    call: { context: 'otpRequest', failure: code(429, 'too_many_requests') },
  },
  {
    key: 'account.error.otpVerifyLimit',
    english: 'Too many tries. Try again in 15 minutes.',
    call: { context: 'otpVerifySms', failure: code(429, 'too_many_requests', '900') },
  },
  {
    key: 'account.error.otpVerifyLimitLater',
    english: 'Too many tries. Try again later.',
    call: { context: 'otpVerifySms', failure: code(429, 'too_many_requests') },
  },
  {
    key: 'account.error.botCheckFailed',
    english: 'We could not check your browser. Try again.',
    call: { context: 'otpRequest', failure: BOT_FAILED },
  },
  {
    key: 'account.error.verificationInvalid',
    english: 'Your code check is no longer valid. Get a new code and try again.',
    call: { context: 'registrationStart', failure: code(422, 'verification_invalid') },
  },
  {
    key: 'account.error.registrationExpired',
    english: 'The time to finish the registration ended. Start again.',
    call: { context: 'registrationEmail', failure: code(422, 'registration_expired') },
  },
  {
    key: 'account.error.registrationMaybeDone',
    english:
      'Your account can already exist. Log in with your mobile number. If you cannot log in, start again.',
  },
  {
    key: 'account.error.registrationIncomplete',
    english: 'Verify your email ID before you set a password.',
    call: { context: 'registrationComplete', failure: code(422, 'registration_incomplete') },
  },
  {
    key: 'account.error.mobileTaken',
    english: 'An account with this mobile number already exists. Log in, or reset your password.',
    call: { context: 'registrationStart', failure: code(409, 'account_exists') },
  },
  {
    key: 'account.error.emailTaken',
    english: 'An account with this email ID already exists. Enter another email ID, or log in.',
    call: { context: 'registrationEmail', failure: code(409, 'account_exists') },
  },
  {
    key: 'account.error.accountTakenNow',
    english:
      'An account with this mobile number or email ID was made a short time ago. Log in, or start again.',
    call: { context: 'registrationComplete', failure: code(409, 'account_exists') },
  },
  {
    key: 'account.error.contactMobileTaken',
    english: 'Another account uses this mobile number. Enter a different number.',
    call: { context: 'contactChangeSms', failure: code(409, 'account_exists') },
  },
  {
    key: 'account.error.contactEmailTaken',
    english: 'Another account uses this email ID. Enter a different email ID.',
    call: { context: 'contactChangeEmail', failure: code(409, 'account_exists') },
  },
  {
    key: 'account.error.contactMobileSame',
    english: 'The new mobile number is the same as your current number. Enter a different number.',
  },
  {
    key: 'account.error.contactEmailSame',
    english: 'The new email ID is the same as your current email ID. Enter a different email ID.',
  },
  {
    key: 'account.error.passwordTooShort',
    english: 'Enter a password of at least 10 characters.',
    call: { context: 'registrationComplete', failure: code(422, 'password_too_short') },
  },
  {
    key: 'account.error.passwordTooLong',
    english: 'Enter a password of 128 characters or fewer.',
    call: { context: 'resetComplete', failure: code(422, 'password_too_long') },
  },
  {
    key: 'account.error.passwordPersonalData',
    english: 'Do not use your name, mobile number or date of birth in the password.',
    call: { context: 'registrationComplete', failure: code(422, 'password_personal_data') },
  },
  { key: 'account.error.passwordMismatch', english: 'Type the same password in both fields.' },
  {
    key: 'account.error.currentPasswordWrong',
    english: 'The current password is wrong. Check it and try again.',
    call: { context: 'passwordChange', failure: code(422, 'current_password_wrong') },
  },
  {
    key: 'account.error.passwordSame',
    english: 'Enter a new password that is different from the current password.',
    call: { context: 'passwordChange', failure: code(422, 'password_same') },
  },
  {
    key: 'account.error.sessionEnded',
    english: 'Your session ended. Log in again.',
    call: { context: 'contactOtp', failure: code(401, 'unauthorized') },
  },
  {
    key: 'account.error.forbidden',
    english: 'We could not accept this request. Reload the page and try again.',
    call: { context: 'otpVerifySms', failure: code(403, 'forbidden') },
  },
  {
    key: 'account.error.badRequest',
    english: 'Check the details that you entered and try again.',
    call: { context: 'registrationStart', failure: code(400, 'bad_request') },
  },
  {
    key: 'account.error.server',
    english: 'We could not complete this now. Try again in a few minutes.',
    call: { context: 'login', failure: UNAVAILABLE },
  },
  { key: 'account.status.loggedOut', english: 'You are logged out.' },
  { key: 'account.status.resendReady', english: 'You can now get a new code.' },
  {
    key: 'account.status.botCheck',
    english: 'Checking your browser. This can take a few seconds.',
  },
];

const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '').sort();
}

function paramsFor(lang: 'en' | 'bn'): Record<string, string> {
  return { n: formatNumber(4, lang), time: formatWait(lang, '900') ?? '' };
}

describe('the messages of the account screens', () => {
  it('TC-R1-116-48 (text) the staff lock has its own text, not the text of the login delay', () => {
    for (const [lang, name] of [
      ['en', 'WBPRB helpdesk'],
      ['bn', 'WBPRB হেল্পডেস্ক'],
    ] as const) {
      const text = accountErrorMessage(lang, 'login', code(403, 'account_staff_locked'));
      expect(text).toContain(name);
      const delay = accountErrorMessage(lang, 'login', code(429, 'too_many_requests'));
      expect(text).not.toBe(delay);
    }
  });

  it('TC-R1-122-16 the limit of the day has its own text with the helpdesk contact', () => {
    const { helpline, email } = loadSiteSettings();
    for (const context of ['otpRequest', 'contactOtp'] as const) {
      const text = (lang: 'en' | 'bn'): string =>
        accountErrorMessage(lang, context, code(429, 'daily_limit_reached', '3600'));
      expect(text('en')).toBe(
        'We cannot send more codes to this mobile number or email ID today. Try again tomorrow. ' +
          `If you need help now, contact the WBPRB helpdesk (${helpline}, ${email}).`,
      );
      expect(text('bn')).toContain(`WBPRB হেল্পডেস্কে (${helpline}, ${email})`);
      expect(text('bn')).toContain('আগামীকাল');
    }
  });

  it('TC-R1-122-16 (contact) an empty contact detail leaves no empty part', () => {
    expect(helpdeskContact({ helpline: '1', email: 'a@example.test' })).toBe(
      ' (1, a@example.test)',
    );
    expect(helpdeskContact({ helpline: '', email: 'a@example.test' })).toBe(' (a@example.test)');
    expect(helpdeskContact({ helpline: '', email: '' })).toBe('');
  });

  it('TC-R1-44-01 (a) each row of MSG gives its English text', () => {
    for (const row of MSG) {
      if (row.call === undefined) {
        expect(at('en', row.key), row.key).toBe(row.english);
        continue;
      }
      const { context, failure, triesLeft } = row.call;
      const options = triesLeft === undefined ? undefined : { triesLeft };
      expect(accountErrorKey('en', context, failure, options).key, row.key).toBe(row.key);
      expect(accountErrorMessage('en', context, failure, options), row.key).toBe(row.english);
    }
  });

  it('TC-R1-44-01 (b) each row gives a Bengali text with the same placeholders', () => {
    for (const row of MSG) {
      const text =
        row.call === undefined
          ? at('bn', row.key)
          : accountErrorMessage(
              'bn',
              row.call.context,
              row.call.failure,
              row.call.triesLeft === undefined ? undefined : { triesLeft: row.call.triesLeft },
            );
      expect(text, row.key).toBe(at('bn', row.key, paramsFor('bn')));
      expect(text, row.key).not.toBe('');
      expect(text, row.key).not.toBe(row.english);
      expect(text, row.key).toMatch(/[ঀ-৿]/);
      expect(placeholders(bn[row.key] ?? ''), row.key).toEqual(placeholders(en[row.key] ?? ''));
      if (/\b4\b/.test(row.english)) expect(text, row.key).toContain('৪');
      if (/\b15\b/.test(row.english)) expect(text, row.key).toContain('১৫');
      expect(text, row.key).not.toMatch(/[0-9]/);
    }
  });

  it('TC-R1-44-01 (c) the 2 files have the same keys', () => {
    expect(checkTranslations(en, bn)).toEqual([]);
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort());
    for (const row of MSG) {
      expect(en[row.key], row.key).toBeTruthy();
      expect(bn[row.key], row.key).toBeTruthy();
    }
    // The planner removed the duplicate of otp.sentTo of @prb/ui.
    expect(Object.hasOwn(en, 'account.otp.sentToEmail')).toBe(false);
  });

  it('TC-R1-44-01 (d) no text shows a code, a status or a forbidden word', () => {
    const codes: string[] = [
      'otp_invalid',
      'bot_check_required',
      'verification_invalid',
      'registration_expired',
      'registration_incomplete',
      'account_exists',
      'password_too_short',
      'password_too_long',
      'password_personal_data',
      'current_password_wrong',
      'password_same',
      'too_many_requests',
      'bad_request',
      'unauthorized',
      'forbidden',
      'internal_error',
      'unsupported_media_type',
    ];
    for (const [key, value] of [...Object.entries(en), ...Object.entries(bn)]) {
      for (const name of codes) expect(value, key).not.toContain(name);
      expect(value, key).not.toMatch(/\b(400|401|403|409|415|422|428|429|500)\b/);
      expect(value, key).not.toContain('Invalid input');
      expect(value, key).not.toContain('Error:');
      expect(value.toLowerCase(), key).not.toContain('oops');
      expect(value.toLowerCase(), key).not.toContain('sorry');
      expect(value, key).not.toContain('!');
    }
  });

  it('TC-R1-44-01 the 2 codes of the password change have a message', () => {
    expect(accountErrorMessage('en', 'passwordChange', code(422, 'current_password_wrong'))).toBe(
      'The current password is wrong. Check it and try again.',
    );
    expect(accountErrorMessage('en', 'passwordChange', code(422, 'password_same'))).toBe(
      'Enter a new password that is different from the current password.',
    );
  });

  it('R1-44 the message of each failure follows the table of the plan', () => {
    const cases: [ErrorContext, ApiFailure, AccountMessageKey, number?][] = [
      ['otpRequest', code(428, 'bot_check_required'), 'account.error.botCheckFailed'],
      ['login', code(400, 'bad_request'), 'account.error.loginFailed'],
      ['session', code(401, 'unauthorized'), 'account.error.sessionEnded'],
      ['resetOtp', code(429, 'too_many_requests', '60'), 'account.error.otpSendLimit'],
      ['contactOtp', code(429, 'too_many_requests'), 'account.error.otpSendLimitLater'],
      ['resetVerify', code(422, 'otp_invalid'), 'account.error.otpWrongSms', 2],
      ['contactVerifySms', code(422, 'otp_invalid'), 'account.error.otpWrongSms', 1],
      ['contactVerifyEmail', code(422, 'otp_invalid'), 'account.error.otpWrongEmail', 3],
      ['otpVerifyEmail', code(422, 'otp_invalid'), 'account.error.otpNoTries'],
      ['contactVerifyEmail', code(422, 'otp_invalid'), 'account.error.otpNoTries', 0],
      [
        'registrationComplete',
        code(422, 'registration_expired'),
        'account.error.registrationExpired',
      ],
      ['resetComplete', code(409, 'account_exists'), 'account.error.server'],
      ['resetComplete', code(422, 'current_password_wrong'), 'account.error.currentPasswordWrong'],
      ['registrationEmail', UNAVAILABLE, 'account.error.server'],
    ];
    for (const [context, failure, key, triesLeft] of cases) {
      const options = triesLeft === undefined ? undefined : { triesLeft };
      expect(accountErrorKey('en', context, failure, options).key, `${context} ${key}`).toBe(key);
    }
    expect(
      accountErrorMessage('en', 'resetVerify', code(422, 'otp_invalid'), { triesLeft: 2 }),
    ).toBe('The code is wrong or expired. Check the SMS and try again. Tries left: 2.');
    expect(at('en', 'account.otp.valid', { time: '10 minutes' })).toBe(
      'The code is valid for 10 minutes.',
    );
    // A placeholder with no parameter stays as it is.
    expect(at('en', 'account.otp.valid', {})).toBe('The code is valid for {time}.');
  });
});
