// R1-16 lead decision L3: the application number is the prefix of the drive and the sequence value,
// with '0' between them to a total of 8 characters. 1 function makes it (TC-R1-16-08).
import { describe, expect, it } from 'vitest';
import {
  APPLICATION_NUMBER_LENGTH,
  ApplicationNumberError,
  applicationNumberOf,
  applicationPrefixOf,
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
    expect(APPLICATION_NUMBER_LENGTH).toBe(8);
    const cases: [string, number, string][] = [
      ['WC', 1, 'WC000001'],
      ['WC', 123456, 'WC123456'],
      ['KPS', 42, 'KPS00042'],
      ['WS', 7, 'WS000007'],
    ];
    for (const [prefix, seq, expected] of cases) {
      const number = applicationNumberOf(prefix, seq);
      expect(number).toBe(expected);
      expect(number).toHaveLength(8);
    }
  });

  it('TC-R1-16-07 boundaries: no cut, no bad input', () => {
    expect(applicationNumberOf('WC', 999999)).toBe('WC999999');
    expect(applicationNumberOf('ABCDEFG', 9)).toBe('ABCDEFG9');
    // Gate 2 (design §9.5: 1,003,363 applications in WBP Constable 2024): a value with more digits
    // than the padding makes a longer number. It never fails and never cuts a digit.
    expect(applicationNumberOf('WC', 1000000)).toBe('WC1000000');
    expect(applicationNumberOf('ABCDEFG', 10)).toBe('ABCDEFG10');
    expect(applicationNumberOf('WC', 1003363)).toBe('WC1003363');
    const bad: [string, number][] = [
      ['WC', 0],
      ['WC', -1],
      ['WC', 1.5],
      ['', 1],
      ['wc', 1],
      ['WC1', 1],
      ['ABCDEFGH', 1],
      ['WC', Number.NaN],
      ['WC', Number.MAX_SAFE_INTEGER + 1],
    ];
    for (const [prefix, seq] of bad) {
      expectInvalid(() => applicationNumberOf(prefix, seq), `(${prefix}, ${String(seq)})`);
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
