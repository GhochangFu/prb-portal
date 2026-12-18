// The checks and the messages of the 2 pages of the staff password reset (R1-45). A form with an
// error sends no request, and no message says if an account exists.
import { describe, expect, it } from 'vitest';
import { passwordMessage, resetMessage, TEXT } from '../lib/messages.js';
import { validateForgot, validateResetCode } from '../lib/reset-forms.js';

const CODE_ERROR = 'Enter the 6-digit code from the e-mail';
const UNAVAILABLE = 'The service is not available now. Try again later.';

// A password of n code points that are not ASCII.
function longPassword(n: number): string {
  return Array.from({ length: n }, (_, i) => String.fromCodePoint(0x4e00 + i)).join('');
}

describe('the form of /sign-in/forgot', () => {
  it('TC-R1-45-04 an empty e-mail and an e-mail of spaces give 1 error', () => {
    for (const email of ['', '   ']) {
      expect(validateForgot(email), JSON.stringify(email)).toEqual({
        errors: [{ field: 'email', message: 'Enter your e-mail address' }],
      });
    }
  });

  it('TC-R1-45-04 the outer spaces go; a long e-mail gives no error; no @ gives the form error', () => {
    expect(validateForgot(' pa1@prb.example.test ')).toEqual({ email: 'pa1@prb.example.test' });
    const long = `${'a'.repeat(237)}@prb.example.test`;
    expect(long).toHaveLength(254);
    expect(validateForgot(long)).toEqual({ email: long });
    expect(validateForgot('pa1')).toEqual({
      errors: [
        {
          field: 'email',
          message: 'Enter an e-mail address in the correct form, like name@example.com',
        },
      ],
    });
  });
});

describe('the form of /sign-in/forgot/code', () => {
  const N1 = 'fake-New-password-2026';

  it('TC-R1-45-05 a code that is not 6 ASCII digits gives the code error (no digit conversion)', () => {
    for (const code of ['', '12345', '1234567', '12a456', '১২৩৪৫৬', '١٢٣٤٥٦']) {
      expect(validateResetCode({ code, password: N1, confirm: N1 }), code).toEqual({
        errors: [{ field: 'code', message: CODE_ERROR }],
      });
    }
  });

  it('TC-R1-45-05 the spaces of the code go; the password goes as typed', () => {
    expect(validateResetCode({ code: ' 123 456 ', password: N1, confirm: N1 })).toEqual({
      code: '123456',
      password: N1,
    });
    const long = longPassword(256);
    expect(validateResetCode({ code: '123456', password: long, confirm: long })).toEqual({
      code: '123456',
      password: long,
    });
  });

  it('TC-R1-45-05 an empty password and 2 different passwords give an error', () => {
    expect(validateResetCode({ code: '123456', password: '', confirm: '' })).toEqual({
      errors: [{ field: 'password', message: 'Enter a new password' }],
    });
    expect(validateResetCode({ code: '123456', password: N1, confirm: `${N1} ` })).toEqual({
      errors: [{ field: 'confirm', message: 'The 2 passwords are not the same.' }],
    });
    expect(validateResetCode({ code: '', password: '', confirm: '' })).toEqual({
      errors: [
        { field: 'code', message: CODE_ERROR },
        { field: 'password', message: 'Enter a new password' },
      ],
    });
  });
});

describe('the messages of the reset pages', () => {
  const error = (http: number, code?: string, retryAfterSeconds?: number) =>
    ({ status: 'error', http, code, retryAfterSeconds }) as const;

  it('TC-R1-45-06 the message of each answer, with no account, e-mail or IP address', () => {
    const passwordCodes = [
      'password_too_short',
      'password_too_long',
      'password_personal_data',
      'password_same',
    ];
    const messages = [
      resetMessage(error(422, 'otp_invalid')),
      resetMessage(error(422, 'verification_invalid')),
      ...passwordCodes.map((code) => resetMessage(error(422, code))),
      resetMessage(error(429, 'too_many_requests', 59)),
      resetMessage(error(429, 'too_many_requests')),
      resetMessage(error(400, 'bad_request')),
      resetMessage(error(500, 'internal_error')),
      resetMessage({ status: 'failed' }),
    ];
    expect(messages).toEqual([
      'The code is not correct or has ended. Check the e-mail or ask for a new code.',
      'The time to change the password has ended. Ask for a new code.',
      ...passwordCodes.map((code) => passwordMessage(code)),
      'Too many tries. Try again after 1 minute.',
      'Too many tries. Try again later.',
      UNAVAILABLE,
      UNAVAILABLE,
      UNAVAILABLE,
    ]);
    expect(messages[0]).toBe(TEXT.resetCodeInvalid);
    expect(messages[1]).toBe(TEXT.resetVerificationEnded);
    for (const message of messages) {
      expect(message).not.toMatch(/account|@|\d+\.\d+\.\d+\.\d+/i);
    }
  });

  it('TC-R1-45-06 (texts) the texts of the reset pages', () => {
    expect(TEXT).toMatchObject({
      forgotLink: 'Forgot your password?',
      resetTitle: 'Reset your password',
      resetSendCode: 'Send code',
      resetCodeSent:
        'If this e-mail address belongs to a staff account that can reset its password, we sent a code to it. The code is valid for 10 minutes.',
      resetCodeTitle: 'Enter the code and a new password',
      resetChange: 'Change password',
      resetConfirmMismatch: 'The 2 passwords are not the same.',
      noticePasswordReset:
        'Your password is changed. Sign in with your new password and your authenticator app.',
    });
  });
});
