// The settings of the portal server. This is the only file of lib that reads process.env.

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
