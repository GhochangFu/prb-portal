import { describe, expect, it } from 'vitest';
import {
  formatIsoDate,
  isLeapYear,
  minusDays,
  minusMonths,
  minusYears,
  parseIsoDate,
  type CivilDate,
} from '../src/dates.js';

function iso(text: string): CivilDate {
  const date = parseIsoDate(text);
  if (date === null) {
    throw new Error(`bad test date ${text}`);
  }
  return date;
}

describe('TC-R1-09-12 (dates) parses only real ISO dates', () => {
  it('parses a leap day', () => {
    expect(parseIsoDate('2024-02-29')).toEqual({ y: 2024, m: 2, d: 29 });
  });

  it.each([
    '2023-02-29',
    '2024-02-30',
    '2024-13-01',
    '2024-1-1',
    '2024-01-01T00:00:00Z',
    '',
    20240101,
    '0000-01-01',
    '২০২৪-০১-০১',
  ])('gives null for %j', (text) => {
    expect(parseIsoDate(text)).toBeNull();
  });
});

describe('TC-R1-09-45 (dates) minus years on a normal day', () => {
  it('goes back whole years', () => {
    expect(minusYears(iso('2024-01-01'), 30, 'forward')).toEqual(iso('1994-01-01'));
    expect(minusYears(iso('2024-01-01'), 20, 'back')).toEqual(iso('2004-01-01'));
  });
});

describe('TC-R1-09-49 (dates) 29 February as the result', () => {
  it('moves the day by the chosen direction', () => {
    expect(minusYears(iso('2024-02-29'), 18, 'back')).toEqual(iso('2006-02-28'));
    expect(minusYears(iso('2024-02-29'), 30, 'forward')).toEqual(iso('1994-03-01'));
    expect(minusYears(iso('2024-02-29'), 32, 'forward')).toEqual(iso('1992-02-29'));
  });
});

describe('TC-R1-09-50 (dates) a reference date near 29 February', () => {
  it('keeps the day of a normal date', () => {
    expect(minusYears(iso('2018-02-28'), 18, 'back')).toEqual(iso('2000-02-28'));
    expect(minusYears(iso('2018-03-01'), 18, 'back')).toEqual(iso('2000-03-01'));
  });
});

describe('TC-R1-09-51 (dates) service start', () => {
  it('subtracts years, months and days in this order', () => {
    const afterYears = minusYears(iso('2024-01-01'), 3, 'back');
    expect(minusDays(minusMonths(afterYears, 6), 15)).toEqual(iso('2020-06-16'));
  });

  it('goes back to the last day of a short month', () => {
    expect(minusMonths(iso('2024-03-31'), 1)).toEqual(iso('2024-02-29'));
    expect(minusMonths(iso('2023-03-31'), 1)).toEqual(iso('2023-02-28'));
    expect(minusMonths(iso('2024-01-15'), 2)).toEqual(iso('2023-11-15'));
  });

  it('subtracts days over a month and a year border', () => {
    expect(minusDays(iso('2024-03-01'), 1)).toEqual(iso('2024-02-29'));
    expect(minusDays(iso('2024-01-01'), 29)).toEqual(iso('2023-12-03'));
  });

  it('knows the leap years', () => {
    expect([1900, 2000, 2023, 2024].map(isLeapYear)).toEqual([false, true, false, true]);
  });

  it('pads the year to 4 digits', () => {
    expect(formatIsoDate({ y: 994, m: 1, d: 5 })).toBe('0994-01-05');
  });
});
