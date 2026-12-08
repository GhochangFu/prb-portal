// The password rules (owner answers Q8 and Q13): 10 to 128 code points in NFC, and no name,
// mobile number or date of birth of the person.
import { AccountRuleError } from '../errors.js';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
// A code point is 1 or 2 UTF-16 units, and NFC makes 1 code point from 4 code points or fewer.
// Thus a text of more than 4096 UTF-16 units has more than 512 code points also in NFC: it is too
// long. This check stops the NFC work on a very long text.
const RAW_UNITS_MAX = 4096;
// The name rule applies only when the name has 3 letters or more (planner decision P9).
const NAME_LETTERS_MIN = 3;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// The NFC form. Throws 'password_too_short' (fewer than 10 code points) or 'password_too_long'
// (more than 128). A value that is not a string is too short.
export function normalizePassword(value: unknown): string {
  if (typeof value !== 'string') throw new AccountRuleError('password_too_short');
  if (value.length > RAW_UNITS_MAX) throw new AccountRuleError('password_too_long');
  const normal = value.normalize('NFC');
  const length = Array.from(normal).length;
  if (length < PASSWORD_MIN) throw new AccountRuleError('password_too_short');
  if (length > PASSWORD_MAX) throw new AccountRuleError('password_too_long');
  return normal;
}

// password is the NFC form. Throws AccountRuleError('password_personal_data').
export function checkPasswordRules(
  password: string,
  person: { name: string; mobile: string; dateOfBirth: string },
): void {
  const text = password.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const name = person.name.toLowerCase().replace(/[^\p{L}]/gu, '');
  // The mobile number, and the date as DDMMYYYY, YYYYMMDD and DDMMYY. An empty part is in each
  // text, so an empty mobile number gives no part, and the date gives parts only in the form
  // YYYY-MM-DD.
  const parts: string[] = [];
  if (person.mobile !== '') parts.push(person.mobile);
  const date = DATE_PATTERN.exec(person.dateOfBirth);
  if (date !== null) {
    const [, year = '', month = '', day = ''] = date;
    parts.push(`${day}${month}${year}`, `${year}${month}${day}`, `${day}${month}${year.slice(2)}`);
  }
  if (Array.from(name).length >= NAME_LETTERS_MIN) parts.push(name);
  if (parts.some((part) => text.includes(part))) {
    throw new AccountRuleError('password_personal_data');
  }
}
