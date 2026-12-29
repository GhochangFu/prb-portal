// The animation of 1 screen of the guide "How to apply" (R1-144), with no page and no clock: the
// pointer goes from field to field 1 time and stops at the last field.

export interface PlayerPosition {
  /** The marked field. */
  index: number;
  /** The last field had its time. */
  ended: boolean;
}

export const FIRST_FIELD: PlayerPosition = { index: 0, ended: false };

/** The position after the time of the marked field. */
export function nextInTime({ index }: PlayerPosition, count: number): PlayerPosition {
  return index + 1 < count ? { index: index + 1, ended: false } : { index, ended: true };
}

/** The position after the button Previous (-1) or Next (1). */
export function moveBy({ index }: PlayerPosition, count: number, by: 1 | -1): PlayerPosition {
  return { index: Math.min(Math.max(index + by, 0), count - 1), ended: false };
}

/** The position after the button Play: at the last field, the screen starts again. */
export function playFrom(position: PlayerPosition, count: number): PlayerPosition {
  return position.ended || position.index >= count - 1 ? FIRST_FIELD : position;
}

const SHORTEST_MS = 3500;
const LONGEST_MS = 10_000;
/** The move of the pointer, and then about 17 characters each second. */
const MOVE_MS = 1000;
const CHARACTER_MS = 60;

/** The time of 1 field: the visitor reads its text. */
export function fieldMs(text: string): number {
  return Math.min(Math.max(MOVE_MS + text.length * CHARACTER_MS, SHORTEST_MS), LONGEST_MS);
}
