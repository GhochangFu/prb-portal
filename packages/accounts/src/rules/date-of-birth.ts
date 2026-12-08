// The date of birth rule (owner answer Q7): a real day from 1900-01-01 to the IST day 14 years
// before the day of the service clock.
import { istDay } from '@prb/audit';
import { AccountRuleError } from '../errors.js';

const DAY_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const FIRST_DAY = '1900-01-01';
const MIN_AGE_YEARS = 14;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// True when the text YYYY-MM-DD is a day of the calendar.
function isRealDay(day: string): boolean {
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  // Date.UTC moves a day that is not real to the next month. A year below 100 becomes 19xx, so
  // such a text is also refused.
  return new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10) === day;
}

// The same month and day 14 years before the IST day of now. 29 February becomes 28 February when
// the target year has no 29 February.
function lastDay(now: Date): string {
  const today = istDay(now);
  const year = Number(today.slice(0, 4)) - MIN_AGE_YEARS;
  let monthDay = today.slice(4);
  if (monthDay === '-02-29' && !isLeapYear(year)) monthDay = '-02-28';
  return `${String(year)}${monthDay}`;
}

// The date as YYYY-MM-DD. now is the service clock.
// Throws AccountRuleError('invalid_date_of_birth').
export function checkDateOfBirth(value: unknown, now: Date): string {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value) || !isRealDay(value)) {
    throw new AccountRuleError('invalid_date_of_birth');
  }
  if (value < FIRST_DAY || value > lastDay(now)) {
    throw new AccountRuleError('invalid_date_of_birth');
  }
  return value;
}
