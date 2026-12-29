// R1-144: the state of the animation of 1 screen of the guide, with no page.
import { describe, expect, it } from 'vitest';
import {
  FIRST_FIELD,
  fieldMs,
  moveBy,
  nextInTime,
  playFrom,
  type PlayerPosition,
} from '../lib/guide-player.js';

const at = (index: number, ended = false): PlayerPosition => ({ index, ended });

describe('the player of the guide', () => {
  it('TC-R1-144-12 the time moves to each field and stops at the last field', () => {
    let position = FIRST_FIELD;
    const seen = [position.index];
    while (!position.ended) {
      position = nextInTime(position, 3);
      seen.push(position.index);
    }
    expect(seen).toEqual([0, 1, 2, 2]);
    expect(nextInTime(at(0), 1)).toEqual(at(0, true));
  });

  it('TC-R1-144-12 previous and next stay in the list', () => {
    expect(moveBy(at(0), 3, 1)).toEqual(at(1));
    expect(moveBy(at(2), 3, 1)).toEqual(at(2));
    expect(moveBy(at(0), 3, -1)).toEqual(at(0));
    expect(moveBy(at(2, true), 3, -1)).toEqual(at(1));
  });

  it('TC-R1-144-12 play goes on, and play at the end starts again', () => {
    expect(playFrom(at(1), 3)).toEqual(at(1));
    expect(playFrom(at(2), 3)).toEqual(FIRST_FIELD);
    expect(playFrom(at(2, true), 3)).toEqual(FIRST_FIELD);
  });

  it('TC-R1-144-12 a longer text has more time, with a limit', () => {
    expect(fieldMs('')).toBe(3500);
    expect(fieldMs('x'.repeat(100))).toBeGreaterThan(fieldMs('x'.repeat(50)));
    expect(fieldMs('x'.repeat(5000))).toBe(10_000);
  });
});
