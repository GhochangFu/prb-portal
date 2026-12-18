import { describe, expect, it } from 'vitest';
import {
  noticeText,
  passwordMessage,
  signInMessage,
  TEXT,
  tooManyTriesMessage,
} from '../lib/messages.js';

const UNAVAILABLE = 'The console is not available now. Try again later.';

describe('console messages', () => {
  it('TC-R1-24-07 the message of 429 gives the minutes, rounded up, and no cause', () => {
    const messages = [
      tooManyTriesMessage(1),
      tooManyTriesMessage(60),
      tooManyTriesMessage(61),
      tooManyTriesMessage(900),
      tooManyTriesMessage(undefined),
    ];
    expect(messages).toEqual([
      'Too many tries. Try again after 1 minute.',
      'Too many tries. Try again after 1 minute.',
      'Too many tries. Try again after 2 minutes.',
      'Too many tries. Try again after 15 minutes.',
      'Too many tries. Try again later.',
    ]);
    for (const message of messages) {
      expect(message).not.toMatch(/account/i);
      expect(message).not.toContain('IP');
    }
  });

  it('TC-R1-24-21 the message of each password error code', () => {
    expect(
      [
        'password_too_short',
        'password_too_long',
        'password_same',
        'password_personal_data',
        'current_password_wrong',
        'x_y',
      ].map(passwordMessage),
    ).toEqual([
      'Enter a password of 12 characters or more.',
      'Enter a password of 256 characters or fewer.',
      'Enter a password that is not the same as the current password.',
      'Do not use your name or your e-mail address in the password.',
      'The current password is not correct.',
      'The password cannot be changed now. Try again.',
    ]);
  });

  it('TC-R1-24-72 each answer of M gives a text of the notes table and no code text', () => {
    const cases: [number, string | undefined, number | undefined, string][] = [
      [401, 'second_factor_invalid', undefined, TEXT.code],
      [409, 'enrolment_started', undefined, TEXT.enrolmentStarted],
      [429, 'too_many_requests', 61, 'Too many tries. Try again after 2 minutes.'],
      [401, undefined, undefined, TEXT.credentials],
      [401, 'unauthorized', undefined, TEXT.credentials],
      [409, 'enrolment_required', undefined, TEXT.pendingEnded],
      [409, 'already_enrolled', undefined, TEXT.pendingEnded],
      [403, 'password_change_required', undefined, TEXT.pendingEnded],
      [500, undefined, undefined, UNAVAILABLE],
      [400, 'zz_zz', undefined, UNAVAILABLE],
    ];
    for (const [status, code, retry, expected] of cases) {
      const message = signInMessage(status, code, retry);
      expect(message).toBe(expected);
      if (code !== undefined) expect(message).not.toContain(code);
    }
    expect(TEXT).toMatchObject({
      credentials: 'The e-mail address or the password is not correct.',
      code: 'The code is not correct. Enter the 6-digit code from your authenticator app.',
      unavailableSignIn: 'The sign-in service is not available now. Try again later.',
      pendingEnded: 'The time to enter the code has ended. Sign in again.',
      enrolmentStarted: 'The set-up has already started. Sign in again to start again.',
      sessionEnded: 'Your session has ended. Sign in again.',
      signedOut: 'You have signed out.',
      unavailable: UNAVAILABLE,
      tooManyLater: 'Too many tries. Try again later.',
      codesOnce: 'The recovery codes are shown only 1 time',
    });
  });

  it('TC-R1-24-72 a notice comes only from the closed list', () => {
    expect(noticeText('session-ended')).toBe(TEXT.sessionEnded);
    expect(noticeText('signed-out')).toBe(TEXT.signedOut);
    expect(noticeText('pending-ended')).toBe(TEXT.pendingEnded);
    expect(noticeText('zz_zz')).toBeUndefined();
    expect(noticeText('toString')).toBeUndefined();
    expect(noticeText(undefined)).toBeUndefined();
  });
  it('TC-R1-52-05 (notice) the notice of the password reset; the list stays closed', () => {
    expect(noticeText('password-reset')).toBe(
      'Your password is changed. Sign in with your new password and your authenticator app.',
    );
    expect(noticeText('password_reset')).toBeUndefined();
  });
});
