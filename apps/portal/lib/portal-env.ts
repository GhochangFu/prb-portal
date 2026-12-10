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
