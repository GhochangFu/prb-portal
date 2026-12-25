// The results of the calls of the account screens to the candidate group C and the OTP service O.
// Types only: the client helpers (lib/account-api.client.ts) make these values, and
// components/account/messages.ts gives the text of each failure.

/** The error codes of the R1-06 candidate routes that the account screens know. */
export type AccountErrorCode =
  | 'otp_invalid'
  | 'bot_check_required'
  | 'verification_invalid'
  | 'registration_expired'
  | 'registration_incomplete'
  | 'account_exists'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_personal_data'
  | 'current_password_wrong'
  | 'password_same'
  | 'too_many_requests'
  // R1-122: no more codes for the recipient in this day. The password reset never gives it.
  | 'daily_limit_reached'
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  // R1-105: the contact change request ended before "This was not me".
  | 'request_not_open'
  // R1-116: staff locked the account (only after the right password).
  | 'account_staff_locked';

export type ApiFailure =
  | { ok: false; kind: 'code'; status: number; code: AccountErrorCode; retryAfter: string | null }
  // 500, 415, an unknown code, a body that is not JSON, a status that the helper does not expect,
  // a network error, a time-out.
  | { ok: false; kind: 'unavailable' }
  // The second answer after a solved challenge was 428 again, or the solver gave no nonce.
  | { ok: false; kind: 'bot_check_failed' };

export type ApiResult<T> = { ok: true; value: T } | ApiFailure;

/** The call that failed. The same code can need a different text in a different call. */
export type ErrorContext =
  | 'login'
  | 'session'
  | 'otpRequest'
  | 'otpVerifySms'
  | 'otpVerifyEmail'
  | 'registrationStart'
  | 'registrationEmail'
  | 'registrationComplete'
  | 'resetOtp'
  | 'resetVerify'
  | 'resetComplete'
  | 'contactOtp'
  | 'contactVerifySms'
  | 'contactVerifyEmail'
  | 'contactChangeSms'
  | 'contactChangeEmail'
  | 'passwordChange';
