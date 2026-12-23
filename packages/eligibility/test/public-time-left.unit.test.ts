// The time left of a drive (R1-97 D-3): always rounded down, never 0 and never negative.
import { describe, expect, it } from 'vitest';
import { timeLeftOf } from '../src/public/time-left.js';
import type { TimeLeft } from '../src/public/types.js';
import { C3, END, LAST, inTimeZones } from './support/public.js';

/** 2024-03-29 23:59:59 India time: the end is END. */
const CLOSES = '2024-03-29T18:29:59.000Z';

const CASES: readonly (readonly [string, TimeLeft | null])[] = [
  [C3, { unit: 'days', count: 19 }],
  ['2024-03-27T18:30:00.000Z', { unit: 'days', count: 2 }],
  ['2024-03-27T18:30:00.001Z', { unit: 'days', count: 1 }],
  ['2024-03-28T18:30:00.000Z', { unit: 'days', count: 1 }],
  ['2024-03-28T18:30:00.001Z', { unit: 'hours', count: 23 }],
  ['2024-03-29T17:30:00.000Z', { unit: 'hours', count: 1 }],
  ['2024-03-29T17:30:00.001Z', { unit: 'minutes', count: 59 }],
  ['2024-03-29T18:29:00.000Z', { unit: 'minutes', count: 1 }],
  ['2024-03-29T18:29:00.001Z', { unit: 'under_minute' }],
  [LAST, { unit: 'under_minute' }],
  [END, null],
  ['2024-03-29T18:30:00.001Z', null],
  ['2025-03-29T18:30:00.000Z', null],
];

describe('the time left', () => {
  it('TC-R1-97-16 the time left is rounded down', () => {
    const results = inTimeZones(['UTC', 'Asia/Kolkata'], () =>
      CASES.map(([now]) => timeLeftOf(CLOSES, new Date(now))),
    );
    for (const result of results) {
      expect(result).toStrictEqual(CASES.map(([, expected]) => expected));
    }
  });
});
