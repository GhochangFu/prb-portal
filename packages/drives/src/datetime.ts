/** A date-time of a drive: `YYYY-MM-DDTHH:mm:ss+05:30` (IST, second precision). */
export type IstDateTime =
  | { ok: true; instant: string; epochSeconds: number }
  | { ok: false; code: 'invalid_value' | 'invalid_timezone' | 'invalid_datetime' };

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2})?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const IST_OFFSET_SECONDS = 19_800;
const SECONDS_PER_DAY = 86_400;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function isRealDate(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** The days from 1970-01-01 to a date of the proleptic Gregorian calendar (integer arithmetic). */
function daysFromEpoch(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const monthFromMarch = (month + 9) % 12;
  const dayOfYear = Math.floor((153 * monthFromMarch + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

/** True when the value is a real date `YYYY-MM-DD`. */
export function isIsoDate(value: string): boolean {
  const match = DATE.exec(value);
  return match !== null && isRealDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** Checks a date-time in IST and gives its UTC instant. No clock and no time zone are used. */
export function parseIstDateTime(value: unknown): IstDateTime {
  if (typeof value !== 'string') {
    return { ok: false, code: 'invalid_value' };
  }
  const match = DATE_TIME.exec(value);
  if (match === null) {
    return { ok: false, code: 'invalid_datetime' };
  }
  if (match[7] !== '+05:30') {
    return { ok: false, code: 'invalid_timezone' };
  }
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (!isRealDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    return { ok: false, code: 'invalid_datetime' };
  }
  const epochSeconds =
    daysFromEpoch(year, month, day) * SECONDS_PER_DAY +
    hour * 3_600 +
    minute * 60 +
    second -
    IST_OFFSET_SECONDS;
  return { ok: true, instant: new Date(epochSeconds * 1_000).toISOString(), epochSeconds };
}
