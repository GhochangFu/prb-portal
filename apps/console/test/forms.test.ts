import { describe, expect, it } from 'vitest';
import { normalizeCode, validatePasswordChange, validateSignIn } from '../lib/forms.js';

describe('form checks of the console', () => {
  it('TC-R1-24-06 (a) empty e-mail and password give 2 errors in order', () => {
    expect(validateSignIn({ email: '', password: '' })).toEqual({
      ok: false,
      errors: [
        { field: 'email', message: 'Enter your e-mail address' },
        { field: 'password', message: 'Enter your password' },
      ],
    });
  });

  it('TC-R1-24-06 (b) an e-mail of spaces gives 1 error', () => {
    expect(validateSignIn({ email: '   ', password: 'x' })).toEqual({
      ok: false,
      errors: [{ field: 'email', message: 'Enter your e-mail address' }],
    });
  });

  it('TC-R1-24-06 (c) the e-mail loses its outer spaces, the password keeps them', () => {
    expect(validateSignIn({ email: ' pa1@prb.example.test ', password: ' Q3 ' })).toEqual({
      ok: true,
      body: { email: 'pa1@prb.example.test', password: ' Q3 ' },
    });
  });

  it('TC-R1-24-06 (d) a password of 256 code points is sent unchanged', () => {
    const password = 'অ'.repeat(128) + 'a'.repeat(128);
    expect(Array.from(password)).toHaveLength(256);
    expect(validateSignIn({ email: 'pa1@prb.example.test', password })).toEqual({
      ok: true,
      body: { email: 'pa1@prb.example.test', password },
    });
  });

  it('TC-R1-24-11 the code input accepts only 6 ASCII digits', () => {
    expect(normalizeCode('')).toEqual({ ok: false, message: 'Enter the 6-digit code' });
    for (const text of ['12345', '1234567', '12a456', '١٢٣٤٥٦', '১২৩৪৫৬']) {
      expect(normalizeCode(text)).toEqual({
        ok: false,
        message: 'Enter the 6-digit code from your authenticator app',
      });
    }
    expect(normalizeCode(' 123 456 ')).toEqual({ ok: true, code: '123456' });
  });

  it('TC-R1-24-21 the 2 new passwords must be the same', () => {
    expect(
      validatePasswordChange({ current: 'Q1', next: 'a-new-password-1', repeat: 'x' }),
    ).toEqual({
      ok: false,
      errors: [{ field: 'repeat', message: 'The 2 new passwords are not the same.' }],
    });
    expect(
      validatePasswordChange({
        current: 'Q1',
        next: 'a-new-password-1',
        repeat: 'a-new-password-1',
      }),
    ).toEqual({ ok: true, body: { currentPassword: 'Q1', newPassword: 'a-new-password-1' } });
  });
});
