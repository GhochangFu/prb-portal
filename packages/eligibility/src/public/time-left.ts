import { LAST_SECOND_MS } from '../window.js';
import type { TimeLeft } from './types.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * The time to the end of the window (`closesAtInstant` + 1 s), always rounded down: days from 24
 * hours, then hours, then minutes. `null` at the end or later.
 */
export function timeLeftOf(closesAtInstant: string, now: Date): TimeLeft | null {
  const left = Date.parse(closesAtInstant) + LAST_SECOND_MS - now.getTime();
  if (left <= 0) return null;
  if (left >= DAY_MS) return { unit: 'days', count: Math.floor(left / DAY_MS) };
  if (left >= HOUR_MS) return { unit: 'hours', count: Math.floor(left / HOUR_MS) };
  if (left >= MINUTE_MS) return { unit: 'minutes', count: Math.floor(left / MINUTE_MS) };
  return { unit: 'under_minute' };
}
