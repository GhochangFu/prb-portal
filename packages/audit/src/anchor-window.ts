// R1-43: the window of the windowed chain check (decision D9 of the item plan). The check reads
// only the anchor objects of the IST day of the read time and of the W days before it, and the
// daily summaries of the day before the first anchor day (the start day). Day prefixes are the
// layout of the anchor keys, so a listing of 1 day reads only that day: the number of objects
// that the check reads does not grow with the history.
import { anchorPrefixOfDay } from './anchors.js';
import { addDays, istDay } from './days.js';

// The highest window: 366 days (1 year, also a leap year).
export const MAX_WINDOW_DAYS = 366;

export interface AnchorWindow {
  windowDays: number;
  // The anchor days 'YYYY-MM-DD', oldest first: windowDays + 1 days, the last is the read day.
  anchorDays: string[];
  // anchorPrefixOfDay of each anchor day, in the same order.
  anchorPrefixes: string[];
  // The day before the first anchor day: its daily summary gives the start point.
  startDay: string;
  // The days of the copies that the check compares: the start day, then the anchor days.
  copyDays: string[];
}

// The window of a check that reads at `readAt`. RangeError for a windowDays that is not an
// integer from 1 to MAX_WINDOW_DAYS.
export function anchorWindow(readAt: Date, windowDays: number): AnchorWindow {
  if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > MAX_WINDOW_DAYS) {
    throw new RangeError('bad window days');
  }
  const today = istDay(readAt);
  const anchorDays: string[] = [];
  for (let n = windowDays; n >= 0; n -= 1) anchorDays.push(addDays(today, -n));
  const startDay = addDays(today, -windowDays - 1);
  return {
    windowDays,
    anchorDays,
    anchorPrefixes: anchorDays.map(anchorPrefixOfDay),
    startDay,
    copyDays: [startDay, ...anchorDays],
  };
}
