// The texts of the console screens (English only) and the messages for the answers of the admin
// group. No message shows a code of the API or a technical detail (spec §16).

export const TEXT = {
  credentials: 'The e-mail address or the password is not correct.',
  code: 'The code is not correct. Enter the 6-digit code from your authenticator app.',
  unavailableSignIn: 'The sign-in service is not available now. Try again later.',
  pendingEnded: 'The time to enter the code has ended. Sign in again.',
  enrolmentStarted: 'The set-up has already started. Sign in again to start again.',
  sessionEnded: 'Your session has ended. Sign in again.',
  signedOut: 'You have signed out.',
  unavailable: 'The console is not available now. Try again later.',
  tooManyLater: 'Too many tries. Try again later.',
  codesOnce: 'The recovery codes are shown only 1 time',
  noAccess: 'You do not have access to this page',
  noFunction: 'Your account has no function in the console now. Ask a super admin.',
  noReadyDrive: 'No drive is ready yet.',
  emptyTitle: 'No figures yet',
  emptyBody: 'The figures show here after the first calculation. The calculation runs each minute.',
  figuresError: 'The figures cannot be shown now. Try again in a minute.',
  driveNotFound: 'Drive not found',
  notGiven: 'Not given',
  enterEmail: 'Enter your e-mail address',
  enterPassword: 'Enter your password',
  enterCode: 'Enter the 6-digit code',
  codeFormat: 'Enter the 6-digit code from your authenticator app',
  passwordsDiffer: 'The 2 new passwords are not the same.',
} as const;

/** The message of a 429: the wait in minutes, rounded up. It does not say what is locked. */
export function tooManyTriesMessage(retryAfterSeconds: number | undefined): string {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) {
    return TEXT.tooManyLater;
  }
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Too many tries. Try again after ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.`;
}

/** The message of an answer of the sign-in, code and enrolment routes. */
export function signInMessage(
  status: number,
  code: string | undefined,
  retryAfterSeconds?: number,
): string {
  if (status === 401 && (code === undefined || code === 'unauthorized')) return TEXT.credentials;
  switch (code) {
    case 'second_factor_invalid':
      return TEXT.code;
    case 'enrolment_started':
      return TEXT.enrolmentStarted;
    case 'too_many_requests':
      return tooManyTriesMessage(retryAfterSeconds);
    case 'enrolment_required':
    case 'already_enrolled':
    case 'password_change_required':
      // The flow starts again.
      return TEXT.pendingEnded;
    default:
      return TEXT.unavailable;
  }
}

const PASSWORD_MESSAGES: Readonly<Record<string, string>> = {
  password_too_short: 'Enter a password of 12 characters or more.',
  password_too_long: 'Enter a password of 256 characters or fewer.',
  password_same: 'Enter a password that is not the same as the current password.',
  password_personal_data: 'Do not use your name or your e-mail address in the password.',
  current_password_wrong: 'The current password is not correct.',
};

/** The message of an error code of PUT /admin/v1/me/password. */
export function passwordMessage(code: string): string {
  return Object.hasOwn(PASSWORD_MESSAGES, code)
    ? (PASSWORD_MESSAGES[code] as string)
    : 'The password cannot be changed now. Try again.';
}

export type NoticeKey = 'session-ended' | 'signed-out' | 'pending-ended';

const NOTICES: Readonly<Record<NoticeKey, string>> = {
  'session-ended': TEXT.sessionEnded,
  'signed-out': TEXT.signedOut,
  'pending-ended': TEXT.pendingEnded,
};

/** The text of the query `notice` of /sign-in (planner decision D3). Another value: no notice. */
export function noticeText(value: string | undefined): string | undefined {
  return value !== undefined && Object.hasOwn(NOTICES, value)
    ? NOTICES[value as NoticeKey]
    : undefined;
}
