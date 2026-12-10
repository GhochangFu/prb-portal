import { daysInMonth, parseIsoDate } from './dates.js';

/** An age in whole years, whole months and days. */
export interface AgeValue {
  years: number;
  months: number;
  days: number;
}

const MONTHS_IN_YEAR = 12;

/**
 * The age on the reference date in whole years, whole months and days. null when a text is not a
 * real YYYY-MM-DD date, or when the birth date is after the reference date. Integer arithmetic
 * only (parseIsoDate and daysInMonth of dates.ts), no clock.
 */
export function ageOn(birthDate: string, referenceDate: string): AgeValue | null {
  const b = parseIsoDate(birthDate);
  const r = parseIsoDate(referenceDate);
  if (b === null || r === null) {
    return null;
  }
  let total = (r.y - b.y) * MONTHS_IN_YEAR + (r.m - b.m);
  let days: number;
  if (r.d >= b.d) {
    days = r.d - b.d;
  } else {
    total -= 1;
    const previous = r.m === 1 ? daysInMonth(r.y - 1, MONTHS_IN_YEAR) : daysInMonth(r.y, r.m - 1);
    days = previous - Math.min(b.d, previous) + r.d;
  }
  if (total < 0) {
    return null;
  }
  return { years: Math.floor(total / MONTHS_IN_YEAR), months: total % MONTHS_IN_YEAR, days };
}
