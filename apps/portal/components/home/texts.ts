// The texts of the home page that have a value (R1-97): the time left, the fee and the notices.
import type { PublicFee, PublicNotice, TimeLeft } from '@prb/eligibility';
import { formatDateTime, formatNumber, formatPaise, type Lang, t } from '@prb/ui';

const NBSP = '\u00a0';

/**
 * The text for the page, with a no-break space where a line must not end: before a slash
 * (`Constable / Lady`), after a day or before am and pm (`7 April`, `11:59 pm`), and between the
 * Bengali part of the day and the time (`রাত ১১:৫৯`).
 */
export function keepTogether(text: string): string {
  return text
    .replaceAll(' / ', `${NBSP}/ `)
    .replace(/(^|[^0-9০-৯])([0-9০-৯]{1,2}) (?=\p{L})/gu, `$1$2${NBSP}`)
    .replace(/([\p{L}\p{M}]) (?=[0-9০-৯]{1,2}:[0-9০-৯]{2})/gu, `$1${NBSP}`);
}

/** The text of a rule on the page: a date in it also keeps its year on the same line. */
export function ruleText(text: string): string {
  return keepTogether(text).replace(/([0-9০-৯]\u00a0[\p{L}\p{M}]+) (?=[0-9০-৯]{4})/gu, '$1\u00a0');
}

const UNIT_KEYS = {
  days: ['timeLeft.day', 'timeLeft.days'],
  hours: ['timeLeft.hour', 'timeLeft.hours'],
  minutes: ['timeLeft.minute', 'timeLeft.minutes'],
} as const;

/** `19 days`, `1 hour`, `less than 1 minute`. */
export function timeLeftText(lang: Lang, left: TimeLeft): string {
  if (left.unit === 'under_minute') return t(lang, 'timeLeft.underMinute');
  const [one, many] = UNIT_KEYS[left.unit];
  return left.count === 1 ? t(lang, one) : t(lang, many, { n: formatNumber(left.count, lang) });
}

/**
 * `₹170`, or the lowest and the highest online fee: `₹20 to ₹170, by category`. `null` when the fee
 * is not known or is 0 for each candidate: the page then says nothing about a fee (R1-151).
 */
export function feeText(lang: Lang, fee: PublicFee | null): string | null {
  if (fee === null || fee.maxPaise === 0) return null;
  const max = formatPaise(fee.maxPaise, lang);
  if (fee.minPaise === fee.maxPaise) return max;
  return t(lang, 'home.fee.range', { min: formatPaise(fee.minPaise, lang), max });
}

/** 1 neutral line with the name of the drive. `near` also has the exact last date and time. */
export function noticeText(lang: Lang, notice: PublicNotice): string {
  return t(lang, `home.notice.${notice.type}`, {
    name: notice.names[lang],
    date: formatDateTime(notice.closesAt, lang),
  });
}
