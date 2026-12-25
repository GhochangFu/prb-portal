// The waits, the countdowns and the masked recipients of the account screens.
import { t, toBengaliDigits, type Lang } from '@prb/ui';
import bn from '../i18n/account.bn.json' with { type: 'json' };
import en from '../i18n/account.en.json' with { type: 'json' };

type UnitKey =
  | 'account.unit.second'
  | 'account.unit.seconds'
  | 'account.unit.minute'
  | 'account.unit.minutes'
  | 'account.unit.hour'
  | 'account.unit.hours';

const UNITS: Readonly<Record<Lang, Readonly<Record<UnitKey, string>>>> = { en, bn };

// Whole seconds as the Retry-After header gives them (R1-06: rounded up).
const WHOLE_SECONDS = /^[0-9]{1,6}$/;

function digits(lang: Lang, text: string): string {
  return lang === 'bn' ? toBengaliDigits(text) : text;
}

function unit(lang: Lang, n: number, one: UnitKey, many: UnitKey): string {
  return UNITS[lang][n === 1 ? one : many].replace('{n}', digits(lang, String(n)));
}

function seconds(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 1 ? value : null;
  if (typeof value !== 'string' || !WHOLE_SECONDS.test(value)) return null;
  const n = Number(value);
  return n >= 1 ? n : null;
}

/** '15 minutes', '1 hour 1 minute'; Bengali digits and unit words for bn. null: no time. */
export function formatWait(
  lang: Lang,
  retryAfter: string | number | null | undefined,
): string | null {
  const s = seconds(retryAfter);
  if (s === null) return null;
  if (s < 60) return unit(lang, s, 'account.unit.second', 'account.unit.seconds');
  const m = Math.ceil(s / 60);
  if (m < 60) return unit(lang, m, 'account.unit.minute', 'account.unit.minutes');
  const h = Math.floor(m / 60);
  const hours = unit(lang, h, 'account.unit.hour', 'account.unit.hours');
  const rest = m % 60;
  if (rest === 0) return hours;
  return `${hours} ${unit(lang, rest, 'account.unit.minute', 'account.unit.minutes')}`;
}

const DAY_SECONDS = 86_400;

/**
 * The exact time of a setting: '10 minutes', '1 minute 30 seconds', '24 hours', '30 days'. It has days
 * from 2 days. formatWait rounds a wait up; this function does not round.
 */
export function formatDuration(lang: Lang, seconds: number): string {
  const days = seconds >= 2 * DAY_SECONDS ? Math.floor(seconds / DAY_SECONDS) : 0;
  const rest = seconds - days * DAY_SECONDS;
  const parts = [
    [Math.floor(rest / 3600), 'account.unit.hour', 'account.unit.hours'],
    [Math.floor((rest % 3600) / 60), 'account.unit.minute', 'account.unit.minutes'],
    [rest % 60, 'account.unit.second', 'account.unit.seconds'],
  ] as const;
  return [
    ...(days === 0 ? [] : [t(lang, 'timeLeft.days', { n: digits(lang, String(days)) })]),
    ...parts.filter(([n]) => n > 0).map(([n, one, many]) => unit(lang, n, one, many)),
  ].join(' ');
}

/** 'm:ss', or 'h:mm:ss' from 1 hour (R1-122); Bengali digits for bn. */
export function formatCountdown(lang: Lang, seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return digits(lang, h === 0 ? `${m}:${s}` : `${h}:${String(m).padStart(2, '0')}:${s}`);
}

/** '9876500011' gives '+91 98XXXXX011' (Latin digits in each language). */
export function maskMobile(mobile: string): string {
  return `+91 ${mobile.slice(0, 2)}XXXXX${mobile.slice(-3)}`;
}

/** 'riya.das@example.test' gives 'ri***@example.test'; the first 2 characters of the local part. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const local = at < 0 ? email : email.slice(0, at);
  const domain = at < 0 ? '' : email.slice(at);
  return `${local.slice(0, 2)}***${domain}`;
}
