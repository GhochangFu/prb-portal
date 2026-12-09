// The rules of a staff account: the e-mail, the name and the password. Each error is a
// StaffRuleError with a code; no error holds a value of the caller.
import { StaffRuleError } from './errors.js';

export const STAFF_EMAIL_MAX = 254;
export const STAFF_NAME_MAX = 200; // code points
export const STAFF_PASSWORD_MIN = 12; // code points
export const STAFF_PASSWORD_MAX = 256; // code points

const EMAIL_PATTERN = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const CONTROL = /\p{Cc}/u;
// A personal text (the local part of the e-mail, a word of the name) counts from 3 code points.
const PERSONAL_MIN = 3;
const MASK_KEEP = 2;
// A code point is 1 or 2 UTF-16 units. Thus a text of more than 2 * 256 units has more than 256
// code points: this check stops the work on a very long text.
const RAW_UNITS_MAX = 2 * STAFF_PASSWORD_MAX;

function codePoints(text: string): number {
  return Array.from(text).length;
}

// The normal form: no white space at the 2 ends, lower case. Throws invalid_email.
export function normalizeStaffEmail(input: string): string {
  const email = input.trim().toLowerCase();
  if (email.length > STAFF_EMAIL_MAX || !EMAIL_PATTERN.test(email)) {
    throw new StaffRuleError('invalid_email');
  }
  return email;
}

// The NFC form with no white space at the 2 ends: 1 to 200 code points, no control character.
// Throws invalid_name.
export function normalizeStaffName(input: string): string {
  const name = input.normalize('NFC').trim();
  const length = codePoints(name);
  if (length < 1 || length > STAFF_NAME_MAX || CONTROL.test(name)) {
    throw new StaffRuleError('invalid_name');
  }
  return name;
}

// The e-mail for a log line: the first 2 characters of the local part, then '***@' and the
// domain. 'sa1@prb.example.test' gives 'sa***@prb.example.test'.
export function maskStaffEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const local = at < 0 ? email : email.slice(0, at);
  const domain = at < 0 ? '' : email.slice(at + 1);
  return `${Array.from(local).slice(0, MASK_KEEP).join('')}***@${domain}`;
}

// password is in NFC. Throws password_too_short (fewer than 12 code points), password_too_long
// (more than 256), or password_personal_data (it contains, with no case, the local part of the
// e-mail or a word of the name, when that text has 3 code points or more).
export function checkStaffPassword(
  password: string,
  account: { email: string; name: string },
): void {
  if (password.length > RAW_UNITS_MAX) throw new StaffRuleError('password_too_long');
  const length = codePoints(password);
  if (length < STAFF_PASSWORD_MIN) throw new StaffRuleError('password_too_short');
  if (length > STAFF_PASSWORD_MAX) throw new StaffRuleError('password_too_long');
  const text = password.toLowerCase();
  const at = account.email.lastIndexOf('@');
  const local = at < 0 ? account.email : account.email.slice(0, at);
  const parts = [local, ...account.name.split(/\s+/)]
    .map((part) => part.toLowerCase())
    .filter((part) => codePoints(part) >= PERSONAL_MIN);
  if (parts.some((part) => text.includes(part))) {
    throw new StaffRuleError('password_personal_data');
  }
}
