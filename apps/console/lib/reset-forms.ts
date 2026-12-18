// The checks of the 2 forms of the staff password reset (R1-45). A form with an error sends no
// request. The admin group checks the rules of the new password.
import { type FieldError, normalizeCode } from './forms';
import { TEXT } from './messages';

// An e-mail address in a simple form: 1 @ with text and no space on each side.
const EMAIL_FORM = /^[^\s@]+@[^\s@]+$/;

/** The form of /sign-in/forgot: the e-mail without its outer spaces. */
export function validateForgot(text: string): { email: string } | { errors: FieldError[] } {
  const email = text.trim();
  if (email === '') return { errors: [{ field: 'email', message: TEXT.enterEmail }] };
  if (!EMAIL_FORM.test(email)) {
    return { errors: [{ field: 'email', message: TEXT.resetEmailForm }] };
  }
  return { email };
}

/**
 * The form of /sign-in/forgot/code: the code with no spaces (6 ASCII digits, no conversion) and
 * the new password as typed (no cut). The 2 passwords must be the same.
 */
export function validateResetCode(input: {
  code: string;
  password: string;
  confirm: string;
}): { code: string; password: string } | { errors: FieldError[] } {
  const errors: FieldError[] = [];
  const code = normalizeCode(input.code);
  if (!code.ok) errors.push({ field: 'code', message: TEXT.resetCodeRequired });
  if (input.password === '') {
    errors.push({ field: 'password', message: TEXT.resetPasswordRequired });
  } else if (input.password !== input.confirm) {
    errors.push({ field: 'confirm', message: TEXT.resetConfirmMismatch });
  }
  if (!code.ok || errors.length > 0) return { errors };
  return { code: code.code, password: input.password };
}
