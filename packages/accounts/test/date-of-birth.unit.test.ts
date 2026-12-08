// The date of birth rules (owner answer Q7): from 1900-01-01 to 14 years before the IST day.
import { describe, expect, it } from 'vitest';
import { checkDateOfBirth } from '../src/index.js';
import { expectRuleError } from './support/rule-error.js';

const T0 = new Date('2026-12-08T10:00:00.000Z');

describe('the date of birth', () => {
  it('TC-R1-06-27 the date of birth rules', () => {
    // (a), (c), (e): accepted.
    for (const day of ['2004-02-29', '1900-01-01', '2012-12-08']) {
      expect(checkDateOfBirth(day, T0)).toBe(day);
    }
    // (b), (d), (f), (g), (h), (i), (j): refused. Also a value that is not a string.
    for (const value of [
      '2003-02-29',
      '1899-12-31',
      '2012-12-09',
      '2027-01-01',
      '14-08-2003',
      '২০০৩-০৮-১৪',
      '',
      '2003-13-01',
      '2003-08-14 ',
      undefined,
      20030814,
    ]) {
      expectRuleError(() => checkDateOfBirth(value, T0), 'invalid_date_of_birth');
    }

    // The last second of 2026-12-08 IST and the first second of 2026-12-09 IST.
    expectRuleError(
      () => checkDateOfBirth('2012-12-09', new Date('2026-12-08T18:29:59Z')),
      'invalid_date_of_birth',
    );
    expect(checkDateOfBirth('2012-12-09', new Date('2026-12-08T18:30:00Z'))).toBe('2012-12-09');

    // On 29 February 2024 (IST) the last day is 28 February 2010: 2010 has no 29 February.
    const leapDay = new Date('2024-02-29T10:00:00Z');
    expect(checkDateOfBirth('2010-02-28', leapDay)).toBe('2010-02-28');
    expectRuleError(() => checkDateOfBirth('2010-03-01', leapDay), 'invalid_date_of_birth');
  });
});
