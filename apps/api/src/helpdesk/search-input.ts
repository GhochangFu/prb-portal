// The input rules of the helpdesk search (R1-25). Each normalize function gives the normal form of
// the text or null. Nothing here reads a database or writes a log line: a search text is a
// candidate value and never leaves the request.
import { REGISTRATION_NO_PATTERN } from '@prb/accounts';

export const HELPDESK_MAX_RESULTS = 20;
export const HELPDESK_BODY_MAX_BYTES = 1024;
export const SEARCH_KINDS = [
  'application_no',
  'registration_no',
  'mobile',
  'email',
  'name_dob',
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
export type SearchInput =
  | { kind: 'application_no' | 'registration_no' | 'mobile' | 'email'; value: string }
  | { kind: 'name_dob'; value: string; dateOfBirth: string };
export interface InputProblem {
  field: 'value' | 'dateOfBirth';
  reason: 'required' | 'too_short' | 'too_long' | 'invalid';
}

const ASCII_ONLY = /^\p{ASCII}*$/u;
const APPLICATION_NO = /^[A-Z]{2}[0-9]{8,10}$/;
const MOBILE = /^[6-9][0-9]{9}$/;
const CONTROL = /\p{Cc}/u;
const EMAIL_BAD = /[\s\p{Cc}]/u;
const EMAIL_MIN = 3;
const EMAIL_MAX = 254;
const NAME_MAX = 100;
const NAME_MIN_LETTERS = 2;
const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const LETTER = /\p{L}/u;
const ALLOWED_KEYS: ReadonlySet<string> = new Set(['kind', 'value', 'dateOfBirth']);

function codePoints(text: string): number {
  return Array.from(text).length;
}

// Only ASCII, trim, capital letters; then the pattern.
function asciiCode(text: string, pattern: RegExp): string | null {
  if (!ASCII_ONLY.test(text)) return null;
  const code = text.trim().toUpperCase();
  return pattern.test(code) ? code : null;
}

export function normalizeApplicationNo(text: string): string | null {
  return asciiCode(text, APPLICATION_NO);
}

export function normalizeRegistrationNo(text: string): string | null {
  return asciiCode(text, REGISTRATION_NO_PATTERN);
}

// Remove each space and each '-'; then 1 leading '+91' or 1 leading '0'; then 10 digits.
export function normalizeMobile(text: string): string | null {
  let digits = text.replace(/[ -]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return MOBILE.test(digits) ? digits : null;
}

export function normalizeEmail(text: string): string | null {
  const email = text.trim().toLowerCase();
  const length = codePoints(email);
  if (length < EMAIL_MIN || length > EMAIL_MAX || EMAIL_BAD.test(email)) return null;
  const parts = email.split('@');
  if (parts.length !== 2 || parts[0] === '' || parts[1] === '') return null;
  return email;
}

// True for YYYY-MM-DD that is a real calendar date. A local copy: the checks of @prb/accounts and
// @prb/drives are not exported.
function isRealDate(text: string): boolean {
  const match = DATE.exec(text);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function checkNameDob(
  value: string,
  dateOfBirth: string | undefined,
): { ok: true; value: string; dateOfBirth: string } | { ok: false; problem: InputProblem } {
  const name = value.normalize('NFC').trim();
  const fail = (field: InputProblem['field'], reason: InputProblem['reason']) => ({
    ok: false as const,
    problem: { field, reason },
  });
  const length = codePoints(name);
  if (length === 0) return fail('value', 'required');
  if (CONTROL.test(name)) return fail('value', 'invalid');
  if (length > NAME_MAX) return fail('value', 'too_long');
  if (Array.from(name).filter((char) => LETTER.test(char)).length < NAME_MIN_LETTERS) {
    return fail('value', 'too_short');
  }
  if (dateOfBirth === undefined || dateOfBirth === '') return fail('dateOfBirth', 'required');
  if (!isRealDate(dateOfBirth)) return fail('dateOfBirth', 'invalid');
  return { ok: true, value: name, dateOfBirth };
}

// The members of a flat JSON object whose values are all strings. null: not such an object, or a
// key given 2 times. JSON.parse keeps only the last of 2 equal keys, so the keys are read from the
// raw text: in a flat object of strings, the string literals are key, value, key, value, ...
export function flatStringObject(text: string): Record<string, string> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  if (!Object.values(parsed).every((member) => typeof member === 'string')) return null;
  const literals = text.match(/"(?:[^"\\]|\\.)*"/gs) ?? [];
  const keys = new Set<string>();
  for (let at = 0; at < literals.length; at += 2) {
    const key = JSON.parse(literals[at] ?? '""') as string;
    if (keys.has(key)) return null;
    keys.add(key);
  }
  return Object.fromEntries(Object.entries(parsed as Record<string, string>));
}

// null: the body gives 400. Only the keys kind, value and dateOfBirth; dateOfBirth only with
// name_dob. The input has the normal form of its value.
export function parseSearchBody(raw: Buffer | undefined): SearchInput | null {
  if (raw === undefined || raw.length > HELPDESK_BODY_MAX_BYTES) return null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    return null;
  }
  const body = flatStringObject(text);
  if (body === null || Object.keys(body).some((key) => !ALLOWED_KEYS.has(key))) return null;
  const { kind, value, dateOfBirth } = body;
  if (value === undefined) return null;
  if (kind === 'name_dob') {
    const checked = checkNameDob(value, dateOfBirth);
    return checked.ok ? { kind, value: checked.value, dateOfBirth: checked.dateOfBirth } : null;
  }
  if (dateOfBirth !== undefined) return null;
  const normalize = {
    application_no: normalizeApplicationNo,
    registration_no: normalizeRegistrationNo,
    mobile: normalizeMobile,
    email: normalizeEmail,
  } as const;
  if (kind === undefined || !Object.hasOwn(normalize, kind)) return null;
  const normal = normalize[kind as keyof typeof normalize](value);
  return normal === null ? null : { kind: kind as keyof typeof normalize, value: normal };
}
