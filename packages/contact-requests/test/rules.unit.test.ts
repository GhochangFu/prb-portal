// The time rules of a request (TC-R1-105-03): the wait of 24 hours and the life of 72 hours.
import { describe, expect, it } from 'vitest';
import { canComplete, isOpen, stateAt, type Lost, type RequestState } from '../src/index.js';
import { DAY_MS, T0, at, requestOf } from './support/samples.js';

const KINDS: readonly Lost[] = ['mobile', 'email', 'both'];
const LIFE_MS = 3 * DAY_MS;

describe('the time rules', () => {
  it('TC-R1-105-03 mobile and email can complete from T0, both from T0+86400', () => {
    const times = [0, DAY_MS - 1, DAY_MS, LIFE_MS - 1];
    const answers = (lost: Lost): boolean[] =>
      times.map((ms) => canComplete(requestOf(lost), at(ms)));
    expect(answers('mobile')).toStrictEqual([true, true, true, true]);
    expect(answers('email')).toStrictEqual([true, true, true, true]);
    expect(answers('both')).toStrictEqual([false, false, true, true]);
    for (const lost of KINDS) {
      expect(times.map((ms) => isOpen(requestOf(lost), at(ms)))).toStrictEqual([
        true,
        true,
        true,
        true,
      ]);
    }
  });

  it('TC-R1-105-03 no kind is open or can complete at T0+259200', () => {
    for (const lost of KINDS) {
      const request = requestOf(lost);
      expect(isOpen(request, at(LIFE_MS))).toBe(false);
      expect(canComplete(request, at(LIFE_MS))).toBe(false);
      expect(stateAt(request, at(LIFE_MS - 1))).toBe('waiting');
      expect(stateAt(request, at(LIFE_MS))).toBe('expired');
    }
  });

  it('TC-R1-105-03 a request with no warning cannot complete', () => {
    for (const lost of KINDS) {
      const request = requestOf(lost, { warnedAt: null, completableFrom: null });
      expect(isOpen(request, at(DAY_MS))).toBe(true);
      expect(canComplete(request, at(DAY_MS))).toBe(false);
    }
  });

  it('TC-R1-105-03 an ended request keeps its state and is not open', () => {
    const ended: readonly RequestState[] = [
      'completed',
      'cancelled',
      'refused',
      'expired',
      'invalid',
    ];
    for (const state of ended) {
      const request = requestOf('mobile', { state });
      for (const ms of [0, LIFE_MS]) {
        expect(stateAt(request, at(ms))).toBe(state);
        expect(isOpen(request, at(ms))).toBe(false);
        expect(canComplete(request, at(ms))).toBe(false);
      }
    }
  });
});
