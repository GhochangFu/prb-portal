// The browser checks of the account screens (decision P6). The name and the password use the rule
// code of @prb/accounts (its sub-paths are safe for a browser). The date of birth, the mobile
// number, the email ID and the log-in text are copies of the server rules (their files import
// Node.js code); test/account-rules.test.ts compares each copy with the server rule.
import { normalizeName } from '@prb/accounts/name';
import { checkPasswordRules, normalizePassword } from '@prb/accounts/password';
import { toAsciiDigits, type Lang } from '@prb/ui';
import type { AccountMessageKey } from '../components/account/messages.js';

export type Checked<T> = { ok: true; value: T } | { ok: false; key: AccountMessageKey };

export type PasswordChecked =
  | { ok: true; value: string } // the password as typed (the server makes the NFC form)
  | { ok: false; field: 'password' | 'confirm'; key: AccountMessageKey };

// The code of an AccountRuleError. The main entry of @prb/accounts has Node.js code, so the check
// reads the field and does not use instanceof.
function ruleCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error;
    if (typeof code === 'string') return code;
  }
  return null;
}

function isOnlySpaces(value: string): boolean {
  return value.replaceAll(' ', '') === '';
}

/** The stored form of the name (normalizeName). Empty or only spaces: account.error.nameRequired. */
export function checkName(value: string): Checked<string> {
  if (isOnlySpaces(value)) return { ok: false, key: 'account.error.nameRequired' };
  try {
    return { ok: true, value: normalizeName(value) };
  } catch (error) {
    if (ruleCode(error) === 'invalid_name') return { ok: false, key: 'account.error.name' };
    throw error;
  }
}

const BENGALI = /\p{Script=Bengali}/u;

/**
 * The name that a candidate types (R1-159, owner 2026-12-31): the English page asks for English
 * letters and refuses Bengali letters. The server and the Bengali page accept both scripts.
 */
export function checkTypedName(value: string, lang: Lang): Checked<string> {
  const name = checkName(value);
  if (name.ok && isNewBengaliName(name.value, null, lang)) {
    return { ok: false, key: 'account.error.name' };
  }
  return name;
}

/** Bengali letters on the English page. The stored name (null: none) stays accepted. */
export function isNewBengaliName(typed: string, stored: string | null, lang: Lang): boolean {
  if (lang !== 'en' || !BENGALI.test(typed)) return false;
  const name = checkName(typed);
  return !name.ok || name.value !== stored;
}

// The date of birth rule of packages/accounts/src/rules/date-of-birth.ts.
const FIRST_DAY = '1900-01-01';
const MIN_AGE_YEARS = 14;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_OR_MONTH = /^[0-9]{1,2}$/;
const YEAR = /^[0-9]{4}$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isRealDay(day: string): boolean {
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10) === day;
}

// The same month and day 14 years before the IST day of now.
function lastDay(now: Date): string {
  const today = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  const year = Number(today.slice(0, 4)) - MIN_AGE_YEARS;
  let monthDay = today.slice(4);
  if (monthDay === '-02-29' && !isLeapYear(year)) monthDay = '-02-28';
  return `${String(year)}${monthDay}`;
}

/** YYYY-MM-DD. All 3 parts empty: account.error.dateOfBirthRequired. Bengali digits are accepted. */
export function checkDateOfBirth(
  parts: { day: string; month: string; year: string },
  now: Date,
): Checked<string> {
  const day = toAsciiDigits(parts.day).trim();
  const month = toAsciiDigits(parts.month).trim();
  const year = toAsciiDigits(parts.year).trim();
  if (day === '' && month === '' && year === '') {
    return { ok: false, key: 'account.error.dateOfBirthRequired' };
  }
  const refused: Checked<string> = { ok: false, key: 'account.error.dateOfBirth' };
  if (!DAY_OR_MONTH.test(day) || !DAY_OR_MONTH.test(month) || !YEAR.test(year)) return refused;
  const text = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  if (!isRealDay(text) || text < FIRST_DAY || text > lastDay(now)) return refused;
  return { ok: true, value: text };
}

// The mobile rule of normalizeRecipient('sms') of @prb/notify.
const MOBILE_INPUT_MAX = 20;
const MOBILE_PATTERN = /^(?:\+91|91|0)?([6-9][0-9]{9})$/;

function normalMobile(value: string): string | null {
  if (value.length > MOBILE_INPUT_MAX) return null;
  const compact = value.replaceAll(' ', '').replaceAll('-', '');
  return MOBILE_PATTERN.exec(compact)?.[1] ?? null;
}

/** The 10 digits. Bengali digits are accepted. */
export function checkMobile(value: string): Checked<string> {
  const mobile = normalMobile(toAsciiDigits(value));
  return mobile === null ? { ok: false, key: 'account.error.mobile' } : { ok: true, value: mobile };
}

// The email rule of normalEmail of @prb/notify.
const ASCII_SPACE = ' \t\n\v\f\r';
const EMAIL_MAX = 254;
const EMAIL_PATTERN = /^[a-z0-9._%+'-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;

function trimAsciiSpace(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && ASCII_SPACE.includes(value.charAt(start))) start += 1;
  while (end > start && ASCII_SPACE.includes(value.charAt(end - 1))) end -= 1;
  return value.slice(start, end);
}

/** The normal form. Empty: account.error.emailRequired. */
export function checkEmail(value: string): Checked<string> {
  const trimmed = trimAsciiSpace(value);
  if (trimmed === '') return { ok: false, key: 'account.error.emailRequired' };
  const normal = trimmed.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  const refused: Checked<string> = { ok: false, key: 'account.error.email' };
  if (normal.length > EMAIL_MAX || !EMAIL_PATTERN.test(normal)) return refused;
  const labels = normal.slice(normal.indexOf('@') + 1).split('.');
  if (labels.some((label) => label.startsWith('-') || label.endsWith('-'))) return refused;
  return { ok: true, value: normal };
}

// The log-in rule of parseLogin of @prb/accounts.
const LOGIN_MAX = 30;
const REGISTRATION_NO_PATTERN = /^WBPRB[0-9]{2}R[0-9]{7}$/;

/** The text as typed. Empty: account.error.loginRequired. */
export function checkLogin(value: string): Checked<string> {
  if (value === '') return { ok: false, key: 'account.error.loginRequired' };
  const refused: Checked<string> = { ok: false, key: 'account.error.login' };
  if (value.length > LOGIN_MAX) return refused;
  // The server does not change the Bengali digits of a log-in text.
  if (normalMobile(value) !== null) return { ok: true, value };
  const registrationNo = value.replace(/[a-z]/g, (letter) => letter.toUpperCase());
  return REGISTRATION_NO_PATTERN.test(registrationNo) ? { ok: true, value } : refused;
}

/**
 * The registration number of a contact change request, with capital letters. Its routes take no
 * mobile number (R1-105).
 */
export function checkRegistrationNo(typed: string):
  | { ok: true; value: string }
  | {
      ok: false;
      key: 'contactRequest.error.registrationNoRequired' | 'contactRequest.error.registrationNo';
    } {
  const value = typed.trim().replace(/[a-z]/g, (letter) => letter.toUpperCase());
  if (value === '') return { ok: false, key: 'contactRequest.error.registrationNoRequired' };
  return REGISTRATION_NO_PATTERN.test(value)
    ? { ok: true, value }
    : { ok: false, key: 'contactRequest.error.registrationNo' };
}

const PASSWORD_KEYS: Readonly<Record<string, AccountMessageKey>> = {
  password_too_short: 'account.error.passwordTooShort',
  password_too_long: 'account.error.passwordTooLong',
  password_personal_data: 'account.error.passwordPersonalData',
};

/** With person: also the personal data rule (registration). Without: only the length (reset). */
export function checkNewPassword(
  password: string,
  confirm: string,
  person?: { name: string; mobile: string; dateOfBirth: string },
): PasswordChecked {
  try {
    const normal = normalizePassword(password);
    if (person !== undefined) {
      const name = checkName(person.name);
      checkPasswordRules(normal, {
        name: name.ok ? name.value : person.name,
        mobile: person.mobile,
        dateOfBirth: person.dateOfBirth,
      });
    }
  } catch (error) {
    const key = PASSWORD_KEYS[ruleCode(error) ?? ''];
    if (key === undefined) throw error;
    return { ok: false, field: 'password', key };
  }
  if (password !== confirm) {
    return { ok: false, field: 'confirm', key: 'account.error.passwordMismatch' };
  }
  return { ok: true, value: password };
}

/**
 * True when the password is not too short for normalizePassword, the check of the server (the live
 * rule at sign-up). A password that is too long is not too short: that error comes at the submit.
 */
export function passwordLengthMet(value: string): boolean {
  try {
    normalizePassword(value);
    return true;
  } catch (error) {
    return ruleCode(error) !== 'password_too_short';
  }
}

/** True when the password has more than 128 code points in NFC (the log-in sends no request). */
export function loginPasswordTooLong(password: string): boolean {
  try {
    normalizePassword(password);
    return false;
  } catch (error) {
    return ruleCode(error) === 'password_too_long';
  }
}
