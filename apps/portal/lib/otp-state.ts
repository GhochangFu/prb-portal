// The state of the OTP step of each account flow (no React): the tries left, the expiry, the wait
// to the next send and the error (owner answer 7: 5 tries, 600 s, 60 s; planner decision P10:
// the portal counts the tries from the answers 422 otp_invalid). The code is never in the state.
import type { Lang } from '@prb/ui';
import { type AccountMessageKey, accountErrorKey } from '../components/account/messages';
import type { ApiFailure } from './account-api.types';

export interface OtpState {
  phase: 'idle' | 'sent';
  /** +1 for each accepted send: the key of OtpInput. */
  sendId: number;
  triesLeft: number;
  /** Epoch ms of the browser clock. */
  expiresAt: number | null;
  /** Epoch ms. */
  resendAt: number | null;
  expired: boolean;
  error: { key: AccountMessageKey; params?: Record<string, string> } | null;
}

export type OtpEvent =
  | { type: 'sent'; now: number; expiresInSeconds: number; resendAfterSeconds: number }
  | { type: 'sendLimited'; now: number; retryAfter: string | null; dayLimit?: boolean }
  | { type: 'invalid' }
  | { type: 'verifyLimited'; retryAfter: string | null }
  | { type: 'expired' }
  | { type: 'failed'; key: AccountMessageKey }
  | { type: 'reset' };

const WHOLE_SECONDS = /^[0-9]{1,6}$/;

/** The seconds of a Retry-After header, or null for another form. */
export function retryAfterSeconds(retryAfter: string | null): number | null {
  if (retryAfter === null || !WHOLE_SECONDS.test(retryAfter)) return null;
  const n = Number(retryAfter);
  return n >= 1 ? n : null;
}

function limited(retryAfter: string | null, dayLimit = false): ApiFailure {
  const code = dayLimit ? 'daily_limit_reached' : 'too_many_requests';
  return { ok: false, kind: 'code', status: 429, code, retryAfter };
}

const INVALID: ApiFailure = {
  ok: false,
  kind: 'code',
  status: 422,
  code: 'otp_invalid',
  retryAfter: null,
};

export function initialOtpState(maxTries: number): OtpState {
  return {
    phase: 'idle',
    sendId: 0,
    triesLeft: maxTries,
    expiresAt: null,
    resendAt: null,
    expired: false,
    error: null,
  };
}

export function otpReducer(
  maxTries: number,
  lang: Lang,
  channel: 'sms' | 'email',
): (state: OtpState, event: OtpEvent) => OtpState {
  const verifyContext = channel === 'sms' ? 'otpVerifySms' : 'otpVerifyEmail';
  return (state, event) => {
    switch (event.type) {
      case 'sent':
        return {
          phase: 'sent',
          sendId: state.sendId + 1,
          triesLeft: maxTries,
          expiresAt: event.now + event.expiresInSeconds * 1000,
          resendAt: event.now + event.resendAfterSeconds * 1000,
          expired: false,
          error: null,
        };
      case 'sendLimited': {
        const seconds = retryAfterSeconds(event.retryAfter);
        return {
          ...state,
          resendAt: seconds === null ? state.resendAt : event.now + seconds * 1000,
          error: accountErrorKey(lang, 'otpRequest', limited(event.retryAfter, event.dayLimit)),
        };
      }
      case 'invalid': {
        const triesLeft = Math.max(0, state.triesLeft - 1);
        return {
          ...state,
          triesLeft,
          error: accountErrorKey(lang, verifyContext, INVALID, { triesLeft }),
        };
      }
      case 'verifyLimited':
        return { ...state, error: accountErrorKey(lang, verifyContext, limited(event.retryAfter)) };
      case 'expired':
        return { ...state, expired: true, error: { key: 'account.error.otpExpired' } };
      case 'failed':
        return { ...state, error: { key: event.key } };
      case 'reset':
        return { ...initialOtpState(maxTries), sendId: state.sendId };
    }
  };
}
