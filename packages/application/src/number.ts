// R1-16 lead decision L3: the application number. This file is the only place that makes the
// format (TC-R1-16-08). The number is the prefix of the drive, then the value of the sequence of
// the drive database, with '0' between them to a total of 8 characters. It never cuts a digit.

/** The length of each application number. */
export const APPLICATION_NUMBER_LENGTH = 8;

/** A prefix, a sequence value or a drive code that cannot give an application number. */
export class ApplicationNumberError extends RangeError {
  readonly code = 'application_number_invalid';

  constructor() {
    super('application_number_invalid');
    this.name = 'ApplicationNumberError';
  }
}

const PREFIX = /^[A-Z]{1,7}$/;

/**
 * prefix + seq, with '0' between them to a total of 8 characters. Throws ApplicationNumberError
 * when the prefix is not 1 to 7 letters A to Z, when seq is not an integer of 1 or more, or when
 * the result would have more than 8 characters. It never cuts a digit.
 */
export function applicationNumberOf(prefix: string, seq: number): string {
  if (!PREFIX.test(prefix) || !Number.isSafeInteger(seq) || seq < 1) {
    throw new ApplicationNumberError();
  }
  const digits = String(seq);
  if (prefix.length + digits.length > APPLICATION_NUMBER_LENGTH) {
    throw new ApplicationNumberError();
  }
  return prefix + digits.padStart(APPLICATION_NUMBER_LENGTH - prefix.length, '0');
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
