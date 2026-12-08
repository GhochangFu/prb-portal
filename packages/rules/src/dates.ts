/** A calendar day. The engine uses integer arithmetic only. */
export interface CivilDate {
  y: number;
  m: number;
  d: number;
}

const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const ISO_FORM = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2 && isLeapYear(y)) {
    return 29;
  }
  return MONTH_LENGTHS[m - 1] ?? 0;
}

/** True when the text has the form YYYY-MM-DD. The day can still be not real. */
export function hasIsoDateForm(text: string): boolean {
  return ISO_FORM.test(text);
}

/** Gives the day for a real YYYY-MM-DD text. Gives null for all other input and for year 0. */
export function parseIsoDate(text: unknown): CivilDate | null {
  if (typeof text !== 'string' || !hasIsoDateForm(text)) {
    return null;
  }
  const y = Number(text.slice(0, 4));
  const m = Number(text.slice(5, 7));
  const d = Number(text.slice(8, 10));
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) {
    return null;
  }
  return { y, m, d };
}

function pad(value: number, length: number): string {
  let out = String(value);
  while (out.length < length) {
    out = `0${out}`;
  }
  return out;
}

export function formatIsoDate(date: CivilDate): string {
  return `${pad(date.y, 4)}-${pad(date.m, 2)}-${pad(date.d, 2)}`;
}

/**
 * Goes back whole years. A result on 29 February in a year that is not a leap year moves to
 * 28 February ('back') or to 1 March ('forward').
 */
export function minusYears(date: CivilDate, years: number, feb29: 'back' | 'forward'): CivilDate {
  const y = date.y - years;
  if (date.m === 2 && date.d === 29 && !isLeapYear(y)) {
    return feb29 === 'back' ? { y, m: 2, d: 28 } : { y, m: 3, d: 1 };
  }
  return { y, m: date.m, d: date.d };
}

/** Goes back whole months. A day that the month does not have moves to the last day. */
export function minusMonths(date: CivilDate, months: number): CivilDate {
  const index = date.y * 12 + (date.m - 1) - months;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  return { y, m, d: Math.min(date.d, daysInMonth(y, m)) };
}

/** Goes back whole days. */
export function minusDays(date: CivilDate, days: number): CivilDate {
  let { y, m, d } = date;
  let left = days;
  while (left > 0) {
    if (d > left) {
      d -= left;
      left = 0;
    } else {
      left -= d;
      m -= 1;
      if (m === 0) {
        m = 12;
        y -= 1;
      }
      d = daysInMonth(y, m);
    }
  }
  return { y, m, d };
}
