// The checks of the console forms in the browser. A form with an error sends no request.
import { TEXT } from './messages.js';

export interface FieldError {
  field: string;
  message: string;
}

/** The sign-in form: the e-mail without its outer spaces; the password as typed (no cut). */
export function validateSignIn(input: {
  email: string;
  password: string;
}): { ok: true; body: { email: string; password: string } } | { ok: false; errors: FieldError[] } {
  const email = input.email.trim();
  const errors: FieldError[] = [];
  if (email === '') errors.push({ field: 'email', message: TEXT.enterEmail });
  if (input.password === '') errors.push({ field: 'password', message: TEXT.enterPassword });
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, body: { email, password: input.password } };
}

/** The 6-digit code: the ASCII spaces go; the rest must be 6 ASCII digits (no conversion). */
export function normalizeCode(
  text: string,
): { ok: true; code: string } | { ok: false; message: string } {
  const code = text.replaceAll(' ', '');
  if (code === '') return { ok: false, message: TEXT.enterCode };
  if (!/^[0-9]{6}$/.test(code)) return { ok: false, message: TEXT.codeFormat };
  return { ok: true, code };
}

/** The password change form. The admin group checks the rules of the new password. */
export function validatePasswordChange(input: {
  current: string;
  next: string;
  repeat: string;
}):
  | { ok: true; body: { currentPassword: string; newPassword: string } }
  | { ok: false; errors: FieldError[] } {
  if (input.next !== input.repeat) {
    return { ok: false, errors: [{ field: 'repeat', message: TEXT.passwordsDiffer }] };
  }
  return { ok: true, body: { currentPassword: input.current, newPassword: input.next } };
}
