// R1-16 owner decision OQ1 (c) of 2026-12-15: the application number. This file is the only place
// that makes the format (TC-R1-16-08). The number is the prefix of the drive, the 2-digit year of
// the drive, then the value of the sequence of the drive database padded with '0' to 7 digits
// (WC240000123; R1-155, owner decision of 2026-12-30: 6 digits before), so 9,999,999 applications
// of 1 drive have numbers of the same length. A larger value gives a longer number: it never cuts a
// digit and never fails for a large value.

/** The digits of the sequence value while the value fits; a larger value makes it longer. */
export const APPLICATION_SEQUENCE_DIGITS = 7;

/** A prefix, a year, a sequence value or a drive code that cannot give an application number. */
export class ApplicationNumberError extends RangeError {
  readonly code = 'application_number_invalid';

  constructor() {
    super('application_number_invalid');
    this.name = 'ApplicationNumberError';
  }
}

const PREFIX = /^[A-Z]{1,7}$/;
const YEAR_OF_DATE = /^([0-9]{4})-/;

/**
 * prefix + the last 2 digits of year + seq padded with '0' to 7 digits; when the digits of seq do
 * not fit, all the digits (for example WC2410000000). Throws ApplicationNumberError when the prefix
 * is not 1 to 7 letters A to Z, when year is not an integer from 1000 to 9999, or when seq is not
 * a safe integer of 1 or more. It never cuts a digit of seq.
 */
export function applicationNumberOf(prefix: string, year: number, seq: number): string {
  if (
    !PREFIX.test(prefix) ||
    !Number.isInteger(year) ||
    year < 1000 ||
    year > 9999 ||
    !Number.isSafeInteger(seq) ||
    seq < 1
  ) {
    throw new ApplicationNumberError();
  }
  const yy = String(year % 100).padStart(2, '0');
  return prefix + yy + String(seq).padStart(APPLICATION_SEQUENCE_DIGITS, '0');
}

/**
 * The year of the drive: the year of `ageReferenceDate` of the drive file (R1-164). It is the year
 * of the recruitment, also when the window opens in the next year: the 3 drives of 2026 open in
 * January 2027, and their numbers have 26 (owner decision). The clock is never used. Throws
 * ApplicationNumberError when `ageReferenceDate` does not start with a year from 1000.
 */
export function driveYearOf(facts: { ageReferenceDate: string }): number {
  const match = YEAR_OF_DATE.exec(facts.ageReferenceDate);
  const year = match === null ? Number.NaN : Number(match[1]);
  if (!(year >= 1000)) throw new ApplicationNumberError();
  return year;
}

/**
 * The first letter, in upper case, of each of the first 2 parts of the drive code that start with
 * a letter (the parts are divided by '_'): the code ab_cd_2024 gives AC, ab_2024 gives A.
 * Throws ApplicationNumberError when no part starts with a letter.
 */
export function applicationPrefixOf(driveCode: string): string {
  const letters = driveCode
    .split('_')
    .map((part) => part.charAt(0).toUpperCase())
    .filter((first) => /^[A-Z]$/.test(first))
    .slice(0, 2)
    .join('');
  if (letters === '') throw new ApplicationNumberError();
  return letters;
}
