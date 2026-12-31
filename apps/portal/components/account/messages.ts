// The texts of the account screens (decision P1: 2 portal files, not packages/ui/i18n) and the
// message of each failed call. No text shows a code, a status or a request ID (spec §16).
import { formatNumber, type Lang } from '@prb/ui';
import bn from '../../i18n/account.bn.json' with { type: 'json' };
import en from '../../i18n/account.en.json' with { type: 'json' };
import type { ApiFailure, ErrorContext } from '../../lib/account-api.types.js';
import { formatWait } from '../../lib/account-format';
import { helpdeskContact } from '../../lib/helpdesk-contact';

export type AccountMessageKey = keyof typeof en;

// The type makes each key of account.en.json a required key of account.bn.json.
const MESSAGES: Readonly<Record<Lang, Readonly<Record<AccountMessageKey, string>>>> = { en, bn };

const PLACEHOLDER = /\{(\w+)\}/g;

/** The text of a key. Each {name} gets params.name; a placeholder with no parameter stays. */
export function at(
  lang: Lang,
  key: AccountMessageKey,
  params?: Readonly<Record<string, string>>,
): string {
  const text = MESSAGES[lang][key];
  if (params === undefined) return text;
  return text.replace(PLACEHOLDER, (match, name: string) => params[name] ?? match);
}

export interface AccountErrorMessage {
  key: AccountMessageKey;
  params?: Record<string, string>;
}

const OTP_SEND: ReadonlySet<ErrorContext> = new Set(['otpRequest', 'resetOtp', 'contactOtp']);
const SMS_VERIFY: ReadonlySet<ErrorContext> = new Set([
  'otpVerifySms',
  'resetVerify',
  'contactVerifySms',
]);
const EMAIL_VERIFY: ReadonlySet<ErrorContext> = new Set(['otpVerifyEmail', 'contactVerifyEmail']);

const ACCOUNT_EXISTS: Partial<Record<ErrorContext, AccountMessageKey>> = {
  registrationStart: 'account.error.mobileTaken',
  registrationEmail: 'account.error.emailTaken',
  registrationComplete: 'account.error.accountTakenNow',
  contactChangeSms: 'account.error.contactMobileTaken',
  contactChangeEmail: 'account.error.contactEmailTaken',
};

function withWait(
  lang: Lang,
  retryAfter: string | null,
  key: AccountMessageKey,
  later: AccountMessageKey,
): AccountErrorMessage {
  const time = formatWait(lang, retryAfter);
  return time === null ? { key: later } : { key, params: { time } };
}

function tooManyRequests(
  lang: Lang,
  context: ErrorContext,
  retryAfter: string | null,
): AccountErrorMessage {
  if (context === 'login') {
    return withWait(
      lang,
      retryAfter,
      'account.error.loginLocked',
      'account.error.loginLockedLater',
    );
  }
  if (OTP_SEND.has(context)) {
    return withWait(
      lang,
      retryAfter,
      'account.error.otpSendLimit',
      'account.error.otpSendLimitLater',
    );
  }
  return withWait(
    lang,
    retryAfter,
    'account.error.otpVerifyLimit',
    'account.error.otpVerifyLimitLater',
  );
}

function otpInvalid(lang: Lang, context: ErrorContext, triesLeft: number | undefined) {
  if (triesLeft !== undefined && triesLeft >= 1) {
    const params = { n: formatNumber(triesLeft, lang) };
    if (SMS_VERIFY.has(context)) return { key: 'account.error.otpWrongSms' as const, params };
    if (EMAIL_VERIFY.has(context)) return { key: 'account.error.otpWrongEmail' as const, params };
  }
  return { key: 'account.error.otpNoTries' as const };
}

/** The key and the parameters of the message of a failed call. */
export function accountErrorKey(
  lang: Lang,
  context: ErrorContext,
  failure: ApiFailure,
  options?: { triesLeft?: number },
): AccountErrorMessage {
  if (failure.kind === 'unavailable') return { key: 'account.error.server' };
  if (failure.kind === 'bot_check_failed') return { key: 'account.error.botCheckFailed' };
  switch (failure.code) {
    case 'bot_check_required':
      return { key: 'account.error.botCheckFailed' };
    case 'unauthorized':
      return {
        key: context === 'login' ? 'account.error.loginFailed' : 'account.error.sessionEnded',
      };
    case 'bad_request':
      return {
        key: context === 'login' ? 'account.error.loginFailed' : 'account.error.badRequest',
      };
    case 'forbidden':
      return { key: 'account.error.forbidden' };
    case 'too_many_requests':
      return tooManyRequests(lang, context, failure.retryAfter);
    case 'daily_limit_reached':
      return { key: 'account.error.otpDayLimit', params: { contact: helpdeskContact() } };
    case 'otp_invalid':
      return otpInvalid(lang, context, options?.triesLeft);
    case 'verification_invalid':
      // The reset also compares the date of birth (R1-159): 1 answer for each cause.
      return {
        key:
          context === 'resetVerify' || context === 'resetComplete'
            ? 'account.error.resetDetails'
            : 'account.error.verificationInvalid',
      };
    case 'registration_expired':
      return { key: 'account.error.registrationExpired' };
    case 'registration_incomplete':
      return { key: 'account.error.registrationIncomplete' };
    case 'account_exists':
      return { key: ACCOUNT_EXISTS[context] ?? 'account.error.server' };
    case 'password_too_short':
      return { key: 'account.error.passwordTooShort' };
    case 'password_too_long':
      return { key: 'account.error.passwordTooLong' };
    case 'password_personal_data':
      return { key: 'account.error.passwordPersonalData' };
    case 'current_password_wrong':
      return { key: 'account.error.currentPasswordWrong' };
    case 'password_same':
      return { key: 'account.error.passwordSame' };
    case 'account_staff_locked':
      return { key: 'account.error.staffLocked' };
    default:
      return { key: 'account.error.server' };
  }
}

/** at(lang, ...accountErrorKey(...)). */
export function accountErrorMessage(
  lang: Lang,
  context: ErrorContext,
  failure: ApiFailure,
  options?: { triesLeft?: number },
): string {
  const { key, params } = accountErrorKey(lang, context, failure, options);
  return at(lang, key, params);
}
