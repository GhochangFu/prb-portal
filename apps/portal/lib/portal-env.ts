// The settings of the portal server. This is the only file of lib that reads process.env.
import { isAbsolute } from 'node:path';

/**
 * CANDIDATE_API_URL: the origin of the candidate group C (planner decision P16). The server pages
 * call C there; the browser never sees it. Required: an http: or https: origin, with no path, no
 * query and no user. If not, it throws (the error page of the portal).
 */
export function candidateApiUrl(): string {
  const value = process.env.CANDIDATE_API_URL;
  let url: URL | undefined;
  try {
    url = value === undefined ? undefined : new URL(value);
  } catch {
    url = undefined;
  }
  if (
    url === undefined ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.origin !== value
  ) {
    throw new Error('CANDIDATE_API_URL must be an http or https origin');
  }
  return url.origin;
}

const WHOLE_NUMBER = /^[0-9]+$/;

/**
 * OTP_MAX_TRIES: the tries of 1 code, the same value as the setting of the OTP service (planner
 * decision P10). Default 5. Another form than a whole number from 1 to 10 (the range of
 * loadOtpConfig of @prb/notify) throws.
 */
export function otpMaxTries(): number {
  const value = process.env.OTP_MAX_TRIES;
  if (value === undefined) return 5;
  const n = WHOLE_NUMBER.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(n) || n < 1 || n > 10) {
    throw new Error('OTP_MAX_TRIES must be a whole number from 1 to 10');
  }
  return n;
}

/**
 * PUBLIC_DRIVES_COPY_SECONDS: the life of the copy of the public list of the drives in the memory of
 * the portal (R1-97 D-7). Default 5. 0: the copy serves only after a failed request. Another form
 * than a whole number from 0 to 60 throws.
 */
export function publicDrivesCopySeconds(): number {
  const value = process.env.PUBLIC_DRIVES_COPY_SECONDS;
  if (value === undefined) return 5;
  const n = WHOLE_NUMBER.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(n) || n > 60) {
    throw new Error('PUBLIC_DRIVES_COPY_SECONDS must be a whole number from 0 to 60');
  }
  return n;
}

/** The settings in the help and policy texts. The services use the same settings. */
export interface TextSettings {
  otpTtlSeconds: number;
  otpResendCooldownSeconds: number;
  otpRecipientLimit: number;
  otpRecipientWindowSeconds: number;
  otpRecipientDayLimit: number;
  sessionIdleSeconds: number;
  sessionAbsoluteSeconds: number;
  loginTrustSeconds: number;
}

/** A whole number from `min` to `max`, with at most `digits` digits. No value gives `fallback`. */
function wholeNumber(
  name: string,
  value: string | undefined,
  digits: number,
  [min, max, fallback]: readonly [number, number, number],
): number {
  if (value === undefined) return fallback;
  const n = WHOLE_NUMBER.test(value) && value.length <= digits ? Number(value) : Number.NaN;
  if (!(n >= min && n <= max)) {
    throw new Error(`${name} must be a whole number from ${String(min)} to ${String(max)}`);
  }
  return n;
}

/**
 * The times and the limits that the help and policy texts show (R1-104, owner answer Q7 of
 * 2026-12-25). Each setting must have the value of the API and of the OTP service. The names, the
 * limits and the defaults are those of loadOtpConfig of @prb/notify (at most 5 digits) and of
 * loadApiConfig (at most 7 digits): TC-R1-104-48. A wrong value throws, and the portal does not start
 * (lib/start-check.ts).
 */
export function textSettings(): TextSettings {
  return {
    otpTtlSeconds: wholeNumber('OTP_TTL_SECONDS', process.env.OTP_TTL_SECONDS, 5, [60, 900, 600]),
    otpResendCooldownSeconds: wholeNumber(
      'OTP_RESEND_COOLDOWN_SECONDS',
      process.env.OTP_RESEND_COOLDOWN_SECONDS,
      5,
      [30, 600, 60],
    ),
    otpRecipientLimit: wholeNumber(
      'OTP_RECIPIENT_LIMIT',
      process.env.OTP_RECIPIENT_LIMIT,
      5,
      [1, 100, 5],
    ),
    otpRecipientWindowSeconds: wholeNumber(
      'OTP_RECIPIENT_WINDOW_SECONDS',
      process.env.OTP_RECIPIENT_WINDOW_SECONDS,
      5,
      [600, 86400, 3600],
    ),
    otpRecipientDayLimit: wholeNumber(
      'OTP_RECIPIENT_DAY_LIMIT',
      process.env.OTP_RECIPIENT_DAY_LIMIT,
      5,
      [1, 100, 15],
    ),
    sessionIdleSeconds: wholeNumber(
      'SESSION_IDLE_SECONDS',
      process.env.SESSION_IDLE_SECONDS,
      7,
      [300, 7200, 1800],
    ),
    sessionAbsoluteSeconds: wholeNumber(
      'SESSION_ABSOLUTE_SECONDS',
      process.env.SESSION_ABSOLUTE_SECONDS,
      7,
      [3600, 86400, 28800],
    ),
    loginTrustSeconds: wholeNumber(
      'LOGIN_TRUST_SECONDS',
      process.env.LOGIN_TRUST_SECONDS,
      7,
      [86400, 7776000, 2592000],
    ),
  };
}

/**
 * PORTAL_SHOW_DRAFTS: 1 shows the help and policy texts that the Board has not approved, with the
 * mark "Draft" (R1-104). Only for development: in production 1 throws, and the portal does not
 * start (lib/start-check.ts). Default 0. Another value throws.
 */
export function showDrafts(): boolean {
  const value = process.env.PORTAL_SHOW_DRAFTS;
  if (value === undefined || value === '0') return false;
  if (value !== '1') throw new Error('PORTAL_SHOW_DRAFTS must be 0 or 1');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('PORTAL_SHOW_DRAFTS must be 0 or not set in production');
  }
  return true;
}

/**
 * PORTAL_BENGALI: 1 shows the Bengali pages and the language links, also in production (R1-151, a
 * request of the Board). Default 0: no page has a language link, and proxy.ts sends each /bn address
 * to the same English address. Another value throws, and the portal does not start
 * (lib/start-check.ts).
 */
export function bengaliShown(): boolean {
  const value = process.env.PORTAL_BENGALI;
  if (value === undefined || value === '0') return false;
  if (value !== '1') throw new Error('PORTAL_BENGALI must be 0 or 1');
  return true;
}

/**
 * GUIDES_DIR: the folder with the guides "How to apply", 1 folder for each drive (R1-144). Not set:
 * no drive has a guide. A path that is not absolute throws, and the portal does not start
 * (lib/start-check.ts).
 */
export function guidesDir(): string | undefined {
  const value = process.env.GUIDES_DIR;
  if (value !== undefined && !isAbsolute(value)) {
    throw new Error('GUIDES_DIR must be an absolute path');
  }
  return value;
}

/**
 * The origin of FILES_S3_PUBLIC_ENDPOINT when it is an http or https URL, else undefined. proxy.ts has
 * its own copy, because it imports nothing from lib/.
 */
export function storageOrigin(): string | undefined {
  const value = process.env.FILES_S3_PUBLIC_ENDPOINT;
  if (value === undefined || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
}
