// R1-16 owner decision OQ1 (c) of 2026-12-15: the application number is the prefix of the drive,
// the 2-digit year of the drive and the sequence value padded with '0' to 6 digits. 1 function
// makes it (TC-R1-16-08).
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
    // Owner decision OQ1 (c) of 2026-12-15: prefix + 2-digit year of the drive + 6-digit
    // sequence value.
    expect(APPLICATION_SEQUENCE_DIGITS).toBe(6);
    const cases: [string, number, number, string][] = [
      ['WC', 2024, 1, 'WC24000001'],
      ['WC', 2024, 123, 'WC24000123'],
      ['WS', 2024, 7, 'WS24000007'],
      ['KC', 2024, 123456, 'KC24123456'],
      ['KS', 2023, 42, 'KS23000042'],
    ];
    for (const [prefix, year, seq, expected] of cases) {
      const number = applicationNumberOf(prefix, year, seq);
      expect(number).toBe(expected);
      expect(number).toHaveLength(10);
    }
  });

  it('TC-R1-16-06 the year of the drive comes from the drive configuration', () => {
    // The year of opensAt as written in the drive file (IST), never the clock.
    expect(driveYearOf({ opensAt: '2024-03-07T00:00:01+05:30' })).toBe(2024);
    expect(driveYearOf({ opensAt: '2023-09-01T00:00:01+05:30' })).toBe(2023);
    // 31 December in IST is 31 December, also when the UTC instant is the same day.
    expect(driveYearOf({ opensAt: '2025-12-31T23:59:59+05:30' })).toBe(2025);
    expect(driveYearOf({ opensAt: '2026-01-01T00:00:01+05:30' })).toBe(2026);
    for (const opensAt of ['', 'x', '24-03-07T00:00:01+05:30', '0999-01-01T00:00:00+05:30']) {
      expectInvalid(() => driveYearOf({ opensAt }), `'${opensAt}'`);
    }
  });

  it('TC-R1-16-07 boundaries: no cut, no bad input', () => {
    expect(applicationNumberOf('WC', 2024, 999999)).toBe('WC24999999');
    expect(applicationNumberOf('WC', 2009, 5)).toBe('WC09000005');
    expect(applicationNumberOf('WC', 2100, 1)).toBe('WC00000001');
    expect(applicationNumberOf('T', 2024, 1)).toBe('T24000001');
    // Design §9.5 (1,003,363 applications in WBP Constable 2024): a value with more digits than
    // the padding makes a longer number. It never fails and never cuts a digit.
    expect(applicationNumberOf('WC', 2024, 1000000)).toBe('WC241000000');
    expect(applicationNumberOf('WC', 2024, 1003363)).toBe('WC241003363');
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
