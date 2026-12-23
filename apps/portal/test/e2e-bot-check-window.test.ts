import { describe, expect, it } from 'vitest';
import { windowWaitMs } from '../e2e/account/bot-check-window';

const WINDOW_SECONDS = 600;
const MARGIN_MS = 30_000;
// A multiple of 600 s: the start of a window.
const START = Date.parse('2026-12-22T10:40:00.000Z');

function waitAt(time: string): number {
  return windowWaitMs(Date.parse(time), WINDOW_SECONDS, MARGIN_MS);
}

describe('the wait for the next window of the bot check', () => {
  it('TC-R1-44-35 waits until the next window when the present one ends in less than the margin', () => {
    // The start of the failed CI run: 200 ms before the end of the window.
    expect(waitAt('2026-12-22T10:39:59.800Z')).toBe(200);
    expect(waitAt('2026-12-22T10:39:59.999Z')).toBe(1);
    expect(waitAt('2026-12-22T10:39:30.001Z')).toBe(29_999);
  });

  it('TC-R1-44-35 does not wait when the margin is in the present window', () => {
    expect(waitAt('2026-12-22T10:39:30.000Z')).toBe(0);
    expect(waitAt('2026-12-22T10:35:00.000Z')).toBe(0);
    expect(waitAt('2026-12-22T10:40:00.000Z')).toBe(0);
  });

  it('TC-R1-44-35 uses the window length of the API', () => {
    expect(windowWaitMs(START + 59_000, 60, MARGIN_MS)).toBe(1_000);
    expect(windowWaitMs(START + 59_000, 600, MARGIN_MS)).toBe(0);
  });

  it('TC-R1-44-35 refuses a window that is not longer than the margin', () => {
    // Each time of such a window is in the margin: the wait would never end.
    expect(() => windowWaitMs(START, 30, MARGIN_MS)).toThrow('margin');
    expect(() => windowWaitMs(START, Number.NaN, MARGIN_MS)).toThrow('margin');
  });
});
