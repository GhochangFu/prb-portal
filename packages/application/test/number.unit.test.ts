// R1-16 owner decision OQ1 (c) of 2026-12-15: the application number is the prefix of the drive,
// the 2-digit year of the drive and the sequence value padded with '0'; 7 digits since R1-155 (owner
// decision of 2026-12-30). 1 function makes it (TC-R1-16-08).
import { describe, expect, it } from 'vitest';
import {
  APPLICATION_SEQUENCE_DIGITS,
  ApplicationNumberError,
  applicationNumberOf,
  applicationPrefixOf,
  driveYearOf,
} from '../src/number.js';

// The error of the call, or undefined when the call does not throw.
function errorOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectInvalid(fn: () => unknown, name: string): void {
  const error = errorOf(fn);
  expect(error, name).toBeInstanceOf(ApplicationNumberError);
  expect((error as ApplicationNumberError).code, name).toBe('application_number_invalid');
}

describe('applicationNumberOf', () => {
  it('TC-R1-16-06 normal numbers', () => {
    // Owner decision OQ1 (c) of 2026-12-15: prefix + 2-digit year of the drive + sequence value. TC-R1-155-01:
    // 7 digits, so each of 99 lakh applications of a drive has a number of the same length.
    expect(APPLICATION_SEQUENCE_DIGITS).toBe(7);
    const cases: [string, number, number, string][] = [
      ['WC', 2024, 1, 'WC240000001'],
      ['WC', 2024, 123, 'WC240000123'],
      ['WS', 2024, 7, 'WS240000007'],
      ['KC', 2024, 123456, 'KC240123456'],
      ['KS', 2023, 42, 'KS230000042'],
    ];
    for (const [prefix, year, seq, expected] of cases) {
      const number = applicationNumberOf(prefix, year, seq);
      expect(number).toBe(expected);
      expect(number).toHaveLength(11);
    }
  });

  it('TC-R1-16-06 the year of the drive comes from the drive configuration', () => {
    // The year of ageReferenceDate as written in the drive file, never the clock.
    expect(driveYearOf({ ageReferenceDate: '2024-01-01' })).toBe(2024);
    expect(driveYearOf({ ageReferenceDate: '2023-12-31' })).toBe(2023);
    for (const ageReferenceDate of ['', 'x', '24-01-01', '0999-01-01']) {
      expectInvalid(() => driveYearOf({ ageReferenceDate }), `'${ageReferenceDate}'`);
    }
  });

  it('TC-R1-164-01 a recruitment of 2026 that opens in January 2027 has the year 26', () => {
    const facts = { opensAt: '2027-01-15T00:01:00+05:30', ageReferenceDate: '2026-01-01' };
    const year = driveYearOf(facts);
    expect(applicationNumberOf(applicationPrefixOf('wbp_cons_2026'), year, 1)).toMatch(/^WC26/);
    expect(applicationNumberOf(applicationPrefixOf('wbp_wsprf_2026'), year, 1)).toMatch(/^WW26/);
    expect(applicationNumberOf(applicationPrefixOf('efr_rifleman_2027'), year, 1)).toMatch(/^ER26/);
  });

  it('TC-R1-16-07 boundaries: no cut, no bad input', () => {
    expect(applicationNumberOf('WC', 2024, 9999999)).toBe('WC249999999');
    expect(applicationNumberOf('WC', 2009, 5)).toBe('WC090000005');
    expect(applicationNumberOf('WC', 2100, 1)).toBe('WC000000001');
    expect(applicationNumberOf('T', 2024, 1)).toBe('T240000001');
    // Design §9.5 (1,003,363 applications in WBP Constable 2024): the same length as the first one.
    expect(applicationNumberOf('WC', 2024, 1003363)).toBe('WC241003363');
    // A value with more digits than the padding makes a longer number. It never fails and never
    // cuts a digit.
    expect(applicationNumberOf('WC', 2024, 10000000)).toBe('WC2410000000');
    const bad: [string, number, number][] = [
      ['WC', 2024, 0],
      ['WC', 2024, -1],
      ['WC', 2024, 1.5],
      ['WC', 2024, Number.NaN],
      ['WC', 2024, Number.MAX_SAFE_INTEGER + 1],
      ['', 2024, 1],
      ['wc', 2024, 1],
      ['WC1', 2024, 1],
      ['ABCDEFGH', 2024, 1],
      ['WC', 999, 1],
      ['WC', 10000, 1],
      ['WC', 2024.5, 1],
      ['WC', Number.NaN, 1],
    ];
    for (const [prefix, year, seq] of bad) {
      expectInvalid(
        () => applicationNumberOf(prefix, year, seq),
        `(${prefix}, ${String(year)}, ${String(seq)})`,
      );
    }
  });
});

describe('applicationPrefixOf', () => {
  it('R1-16 L3 the prefix of a drive code', () => {
    expect(applicationPrefixOf('wbp_cons_2024')).toBe('WC');
    expect(applicationPrefixOf('wbp_si_2024')).toBe('WS');
    expect(applicationPrefixOf('kp_cons_2024')).toBe('KC');
    expect(applicationPrefixOf('kp_si_2023')).toBe('KS');
    expect(applicationPrefixOf('t_docs_2024')).toBe('TD');
    expect(applicationPrefixOf('test')).toBe('T');
    expect(applicationPrefixOf('x_2024')).toBe('X');
    expectInvalid(() => applicationPrefixOf('_'), "'_'");
    expectInvalid(() => applicationPrefixOf(''), "''");
  });
});
