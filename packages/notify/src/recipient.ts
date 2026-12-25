// The recipient rules (design 16, 18): the normal form of a mobile number and of an email address,
// the masked form for the log, and the keyed hash for the Redis keys. An error never holds the
// value of the caller.
import { createHmac } from 'node:crypto';
import { NotifyError } from './errors.js';

export const CHANNELS = ['sms', 'email'] as const;
export type Channel = (typeof CHANNELS)[number];
// R1-22: application_edit is the OTP before an edit of a submitted application (SMS to the mobile
// and e-mail to the e-mail address of the account, behind a login; owner answer Q5 (b)).
// R1-45: staff_password_reset is the reset of a staff password (admin group, e-mail only).
// R1-105: contact_request is the 2 codes of a staff change of contact details (pair.service.ts).
export const PURPOSES = [
  'registration',
  'password_reset',
  'contact_change',
  'application_edit',
  'staff_password_reset',
  'contact_request',
] as const;
export type Purpose = (typeof PURPOSES)[number];
// The purposes of the public candidate routes (not staff_password_reset and not contact_request).
export const PUBLIC_PURPOSES = ['registration', 'password_reset'] as const;

const MOBILE_INPUT_MAX = 20;
// +91, 91, 0 or no prefix, then 10 ASCII digits with the first digit 6 to 9.
const MOBILE_PATTERN = /^(?:\+91|91|0)?([6-9][0-9]{9})$/;
const ASCII_SPACE = ' \t\n\v\f\r';
const EMAIL_MAX = 254;
const EMAIL_PATTERN = /^[a-z0-9._%+'-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;
// A run of 3 or more digits.
const DIGIT_RUN = /[0-9]{3,}/g;

// The normal form of a mobile number (the 10 digits), or null when the number is not valid.
function normalMobile(value: string): string | null {
  if (value.length > MOBILE_INPUT_MAX) return null;
  const compact = value.replaceAll(' ', '').replaceAll('-', '');
  return MOBILE_PATTERN.exec(compact)?.[1] ?? null;
}

// The normal form of an email address, or null when the address is not valid. Remove the ASCII
// white space at the 2 ends. Only ASCII letters change to lower case. The settings use the same
// rule for EMAIL_FROM.
export function normalEmail(value: string): string | null {
  let start = 0;
  let end = value.length;
  while (start < end && ASCII_SPACE.includes(value.charAt(start))) start += 1;
  while (end > start && ASCII_SPACE.includes(value.charAt(end - 1))) end -= 1;
  // The length comes first: no work for each letter of a very long text (R1-35).
  if (end - start > EMAIL_MAX) return null;
  const normal = value.slice(start, end).replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  if (!EMAIL_PATTERN.test(normal)) return null;
  const labels = normal.slice(normal.indexOf('@') + 1).split('.');
  if (labels.some((label) => label.startsWith('-') || label.endsWith('-'))) return null;
  return normal;
}

// The normal form of a recipient. Throws NotifyError('invalid_recipient').
export function normalizeRecipient(channel: Channel, value: unknown): string {
  if (typeof value !== 'string') throw new NotifyError('invalid_recipient');
  const normal = channel === 'sms' ? normalMobile(value) : normalEmail(value);
  if (normal === null) throw new NotifyError('invalid_recipient');
  return normal;
}

// The masked form of a normal recipient, for the log. Mobile: digits 1 and 2, 6 stars, digits 9
// and 10. Email: the first 2 characters of the local part, 3 stars, then the domain. Then each
// digit after the second of a run of 3 or more digits becomes a star.
export function maskRecipient(channel: Channel, normal: string): string {
  let masked: string;
  if (channel === 'sms') {
    masked = `${normal.slice(0, 2)}******${normal.slice(8, 10)}`;
  } else {
    const at = normal.indexOf('@');
    const local = at < 0 ? normal : normal.slice(0, at);
    const domain = at < 0 ? '' : normal.slice(at + 1);
    masked = `${local.slice(0, 2)}***@${domain}`;
  }
  return masked.replace(DIGIT_RUN, (run) => `${run.slice(0, 2)}${'*'.repeat(run.length - 2)}`);
}

// The keyed hash of a recipient: lower-case hex of HMAC-SHA256 of recipient:<channel>:<normal>.
export function recipientHash(hmacKey: string, channel: Channel, normal: string): string {
  return createHmac('sha256', hmacKey).update(`recipient:${channel}:${normal}`).digest('hex');
}

// The SMS address of a normal mobile number.
export function smsAddress(normalMobile: string): string {
  return `+91${normalMobile}`;
}
