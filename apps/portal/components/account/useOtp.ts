'use client';
// The OTP step of each account flow: send (and resend) a code, verify it, the timers of the
// expiry and of the resend wait. The code and the verification token are never in the state.
import { type Lang } from '@prb/ui';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { OtpSent, Verified } from '../../lib/account-api.client';
import type { ApiResult, ErrorContext } from '../../lib/account-api.types';
import { formatWait } from '../../lib/account-format';
import { initialOtpState, otpReducer, type OtpState, retryAfterSeconds } from '../../lib/otp-state';
import { accountErrorKey, at, type AccountErrorMessage } from './messages';

const DIGITS = /^[0-9]+$/;

export interface OtpControl {
  state: OtpState;
  sending: boolean;
  verifying: boolean;
  solving: boolean;
  /** The seconds to the next send (from resendAt), 0 when a send is possible. Set at each event. */
  waitSeconds: number;
  /** The validity of the last accepted code in seconds, or null before the first send. */
  expiresInSeconds: number | null;
  /** +1 after each wrong code: the boxes mount again and are empty. */
  clearCount: number;
  /** The text of the resend live region: the wait after a send, then "You can now get a new code". */
  resendNotice: string;
  /** Sends a code (first send and resend). No request while a request runs. True when accepted. */
  send(): Promise<boolean>;
  /** Verifies. No request for a code of another length, with no tries left, or after the expiry. */
  verify(code: string): Promise<void>;
  reset(): void;
}

export function useOtp(options: {
  lang: Lang;
  channel: 'sms' | 'email';
  maxTries: number;
  /** The digits of `verify`: 6 (the default), or 12 for the 2 codes of a contact request (R1-105). */
  digits?: number;
  /** The host wraps it in withBotCheck if needed, and gives onSolving to withBotCheck. */
  send: (onSolving: (solving: boolean) => void) => Promise<ApiResult<OtpSent>>;
  verify: (code: string) => Promise<ApiResult<Verified>>;
  sendContext: ErrorContext;
  verifyContext: ErrorContext;
  onVerified: (verificationToken: string) => void | Promise<void>;
  /** A 401 of a route with a session. */
  onUnauthorized?: () => void;
  /** A 422 verification_invalid of the send or the verify (a token of an earlier step is gone). */
  onVerificationInvalid?: (message: AccountErrorMessage) => void;
}): OtpControl {
  const { lang, channel, maxTries } = options;
  const reducer = useMemo(() => otpReducer(maxTries, lang, channel), [maxTries, lang, channel]);
  const [state, dispatch] = useReducer(reducer, maxTries, initialOtpState);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [solving, setSolving] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [expiresInSeconds, setExpiresInSeconds] = useState<number | null>(null);
  const [clearCount, setClearCount] = useState(0);
  const [resendNotice, setResendNotice] = useState('');

  // The latest values for the callbacks: a request never runs twice, and a callback never reads
  // an old state.
  const busy = useRef(false);
  const latest = useRef({ state, options });
  useEffect(() => {
    latest.current = { state, options };
  });

  // The expiry of the code.
  const { expiresAt, resendAt, phase } = state;
  useEffect(() => {
    if (expiresAt === null) return undefined;
    const timer = setTimeout(
      () => {
        dispatch({ type: 'expired' });
      },
      Math.max(0, expiresAt - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [expiresAt]);

  // The end of the resend wait.
  useEffect(() => {
    if (resendAt === null) return undefined;
    const timer = setTimeout(
      () => {
        setWaitSeconds(0);
        if (phase === 'sent') setResendNotice(at(lang, 'account.status.resendReady'));
      },
      Math.max(0, resendAt - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [resendAt, phase, lang]);

  const send = useCallback(async (): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setSending(true);
    const current = latest.current.options;
    try {
      const result = await current.send(setSolving);
      const now = Date.now();
      if (result.ok) {
        const { expiresInSeconds: expires, resendAfterSeconds } = result.value;
        dispatch({ type: 'sent', now, expiresInSeconds: expires, resendAfterSeconds });
        setExpiresInSeconds(expires);
        setWaitSeconds(resendAfterSeconds);
        setResendNotice(
          at(lang, 'account.otp.resendWait', {
            time: formatWait(lang, resendAfterSeconds) ?? '',
          }),
        );
        return true;
      }
      if (result.kind === 'code' && result.code === 'unauthorized' && current.onUnauthorized) {
        current.onUnauthorized();
        return false;
      }
      const dayLimit = result.kind === 'code' && result.code === 'daily_limit_reached';
      if (result.kind === 'code' && (dayLimit || result.code === 'too_many_requests')) {
        dispatch({ type: 'sendLimited', now, retryAfter: result.retryAfter, dayLimit });
        const seconds = retryAfterSeconds(result.retryAfter);
        if (seconds !== null) setWaitSeconds(seconds);
        return false;
      }
      if (
        result.kind === 'code' &&
        result.code === 'verification_invalid' &&
        current.onVerificationInvalid
      ) {
        current.onVerificationInvalid(accountErrorKey(lang, current.sendContext, result));
        return false;
      }
      dispatch({ type: 'failed', key: accountErrorKey(lang, current.sendContext, result).key });
      return false;
    } finally {
      busy.current = false;
      setSending(false);
    }
  }, [lang]);

  const verify = useCallback(
    async (code: string): Promise<void> => {
      const { state: now, options: current } = latest.current;
      if (busy.current || !DIGITS.test(code) || code.length !== (current.digits ?? 6)) return;
      if (now.phase !== 'sent' || now.triesLeft <= 0 || now.expired) return;
      busy.current = true;
      setVerifying(true);
      try {
        const result = await current.verify(code);
        if (result.ok) {
          await current.onVerified(result.value.verificationToken);
          return;
        }
        if (result.kind === 'code' && result.code === 'otp_invalid') {
          dispatch({ type: 'invalid' });
          setClearCount((n) => n + 1);
          const left = now.resendAt === null ? 0 : Math.ceil((now.resendAt - Date.now()) / 1000);
          setWaitSeconds(Math.max(0, left));
          return;
        }
        if (result.kind === 'code' && result.code === 'unauthorized' && current.onUnauthorized) {
          current.onUnauthorized();
          return;
        }
        if (result.kind === 'code' && result.code === 'too_many_requests') {
          dispatch({ type: 'verifyLimited', retryAfter: result.retryAfter });
          return;
        }
        if (
          result.kind === 'code' &&
          result.code === 'verification_invalid' &&
          current.onVerificationInvalid
        ) {
          current.onVerificationInvalid(accountErrorKey(lang, current.verifyContext, result));
          return;
        }
        dispatch({ type: 'failed', key: accountErrorKey(lang, current.verifyContext, result).key });
      } finally {
        busy.current = false;
        setVerifying(false);
      }
    },
    [lang],
  );

  const reset = useCallback(() => {
    dispatch({ type: 'reset' });
    setWaitSeconds(0);
    setExpiresInSeconds(null);
    setResendNotice('');
  }, []);

  return {
    state,
    sending,
    verifying,
    solving,
    waitSeconds,
    expiresInSeconds,
    clearCount,
    resendNotice,
    send,
    verify,
    reset,
  };
}
