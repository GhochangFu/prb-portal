// Numbers, money, file sizes and dates in English and Bengali (owner answer 4).
// Decision D7: the text does not come from Intl. Intl gives only the numbers of a date in the time
// zone Asia/Kolkata; the month names, the digits and the grouping are the tables of this file, so
// the server and the browser give the same text.
import type { Lang } from './i18n.js';

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

/** Changes each ASCII digit to the Bengali digit. Other characters stay as they are. */
export function toBengaliDigits(text: string): string {
  return text.replace(/[0-9]/g, (d) => BENGALI_DIGITS[Number(d)] ?? d);
}

const ASCII_OF_BENGALI = new Map(BENGALI_DIGITS.map((digit, index) => [digit, String(index)]));

/** Changes each Bengali digit (the 10 code points from 0x09E6) to the ASCII digit. */
export function toAsciiDigits(text: string): string {
  return Array.from(text, (char) => ASCII_OF_BENGALI.get(char) ?? char).join('');
}

function digits(text: string, lang: Lang): string {
  return lang === 'bn' ? toBengaliDigits(text) : text;
}

function assertCount(n: number, what: string): void {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new RangeError(`${what} must be an integer of 0 or more`);
  }
}

/** Indian grouping: the last 3 digits, then groups of 2 (1,84,233). */
export function formatNumber(n: number, lang: Lang = 'en'): string {
  assertCount(n, 'formatNumber');
  const text = String(n);
  const last3 = text.slice(-3);
  const rest = text.slice(0, -3);
  const grouped = rest === '' ? last3 : `${rest.replace(/\B(?=(\d{2})+$)/g, ',')},${last3}`;
  return digits(grouped, lang);
}

/** Rupees: '₹' and the number (₹1,20,000). */
export function formatMoney(n: number, lang: Lang = 'en'): string {
  return `₹${formatNumber(n, lang)}`;
}

/** Paise as rupees: 17000 gives ₹170; 17050 gives ₹170.50. Throws RangeError as formatNumber. */
export function formatPaise(paise: number, lang: Lang = 'en'): string {
  assertCount(paise, 'formatPaise');
  const rupees = formatMoney(Math.floor(paise / 100), lang);
  const rest = paise % 100;
  return rest === 0 ? rupees : `${rupees}.${digits(String(rest).padStart(2, '0'), lang)}`;
}

const KB = 1024;
const MB = 1024 * 1024;

/** 1 KB = 1,024 bytes. KB below 1 MB, then MB with one decimal. The unit stays in Latin letters. */
export function formatFileSize(bytes: number, lang: Lang = 'en'): string {
  assertCount(bytes, 'formatFileSize');
  const kb = Math.round(bytes / KB);
  if (kb < KB) return `${formatNumber(kb, lang)} KB`;
  return `${digits((bytes / MB).toFixed(1), lang)} MB`;
}

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTHS_EN_SHORT = MONTHS_EN.map((name) => name.slice(0, 3));
const MONTHS_BN = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

interface Parts {
  year: number;
  month: number; // 1 to 12
  day: number;
  hour: number; // 0 to 23
  minute: number;
}

const KOLKATA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

function toDate(value: Date | string): Date {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date: ${String(value)}`);
  return date;
}

/** The numbers of a moment in the time zone Asia/Kolkata. */
function kolkataParts(value: Date | string): Parts {
  const parts = KOLKATA.formatToParts(toDate(value));
  const part = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value);
  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
  };
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A `YYYY-MM-DD` text is a calendar date: no time zone change. */
function calendarParts(value: Date | string): Pick<Parts, 'year' | 'month' | 'day'> {
  const match = typeof value === 'string' ? CALENDAR_DATE.exec(value) : null;
  if (match === null) return kolkataParts(value);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new RangeError(`Invalid date: ${String(value)}`);
  }
  return { year, month, day };
}

function dateText(
  { year, month, day }: Pick<Parts, 'year' | 'month' | 'day'>,
  lang: Lang,
  style: 'long' | 'short',
): string {
  if (lang === 'bn')
    return `${digits(String(day), lang)} ${MONTHS_BN[month - 1] ?? ''} ${digits(String(year), lang)}`;
  const names = style === 'long' ? MONTHS_EN : MONTHS_EN_SHORT;
  return `${day} ${names[month - 1] ?? ''} ${year}`;
}

/** `7 December 2026` (long) or `15 Jan 2027` (short); Bengali: `৭ ডিসেম্বর ২০২৬`. */
export function formatDate(
  date: Date | string,
  lang: Lang = 'en',
  style: 'long' | 'short' = 'long',
): string {
  return dateText(calendarParts(date), lang, style);
}

/** The Bengali word for the part of the day (a draft for the Board reviewer, question Q7). */
function bengaliDayPart(hour: number): string {
  if (hour >= 6 && hour < 12) return 'সকাল';
  if (hour >= 12 && hour < 16) return 'দুপুর';
  if (hour >= 16 && hour < 18) return 'বিকেল';
  if (hour >= 18 && hour < 20) return 'সন্ধ্যা';
  return 'রাত';
}

function timeText(parts: Parts, lang: Lang): string {
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const clock = `${hour12}:${String(parts.minute).padStart(2, '0')}`;
  if (lang === 'bn') return `${bengaliDayPart(parts.hour)} ${toBengaliDigits(clock)}`;
  return `${clock} ${parts.hour < 12 ? 'am' : 'pm'}`;
}

/** `2:54 pm`; Bengali: `দুপুর ২:৫৪`. Time zone Asia/Kolkata. Throws RangeError for a date that is not valid. */
export function formatTime(date: Date | string, lang: Lang = 'en'): string {
  return timeText(kolkataParts(date), lang);
}

/** `15 January 2027, 11:59 pm`; Bengali: `১৫ জানুয়ারি ২০২৭, রাত ১১:৫৯`. */
export function formatDateTime(date: Date | string, lang: Lang = 'en'): string {
  const parts = kolkataParts(date);
  return `${dateText(parts, lang, 'long')}, ${timeText(parts, lang)}`;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Whole days left, rounded up, only when 0 < remaining time <= 72 h. If not, null. */
export function daysLeft(now: Date, lastDate: Date): number | null {
  const remaining = lastDate.getTime() - now.getTime();
  if (!(remaining > 0) || remaining > 72 * HOUR) return null;
  return Math.ceil(remaining / DAY);
}
