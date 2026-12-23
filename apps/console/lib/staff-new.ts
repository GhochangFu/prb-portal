// The check of the form "New staff account" and the outcome of the create (R1-106). The name and
// the e-mail address have the rules of packages/staff/src/rules.ts: a small copy, because the root
// entry of @prb/staff has the store and the password hasher (TC-R1-106-26 compares the 2). The
// admin group checks each value again. No 'server-only': the client form uses these functions.
import { isStaffRole } from '@prb/staff/catalogue';
import type { Call } from './admin-api.client';
import { reasonError } from './drive-view';
import { STAFF_TEXT } from './staff-text';

const NAME_MAX = 200; // code points
const EMAIL_MAX = 254;
const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const CONTROL = /\p{Cc}/u;

export type NewStaffField = 'name' | 'email' | 'role' | 'reason';

function nameOk(input: string): boolean {
  const name = input.normalize('NFC').trim();
  const length = Array.from(name).length;
  return length >= 1 && length <= NAME_MAX && !CONTROL.test(name);
}

function emailOk(input: string): boolean {
  const email = input.trim().toLowerCase();
  return email.length <= EMAIL_MAX && EMAIL.test(email);
}

/** The errors of the form before the call, in the order of the fields. [] when it is valid. */
export function newStaffErrors(input: {
  name: string;
  email: string;
  role: string;
  reason: string;
}): { field: NewStaffField; message: string }[] {
  const texts = STAFF_TEXT.new.errors;
  const errors: { field: NewStaffField; message: string }[] = [];
  if (!nameOk(input.name)) errors.push({ field: 'name', message: texts.name });
  if (!emailOk(input.email)) errors.push({ field: 'email', message: texts.email });
  if (!isStaffRole(input.role)) errors.push({ field: 'role', message: texts.role });
  const reason = reasonError(input.reason);
  if (reason !== null) errors.push({ field: 'reason', message: STAFF_TEXT.formErrors[reason] });
  return errors;
}

export type CreateOutcome =
  | { kind: 'created'; id: string; password: string; expiresAt: string }
  | { kind: 'maybe-exists' }
  | { kind: 'field-error'; field: NewStaffField; message: string }
  | { kind: 'check' }
  | { kind: 'not-created' }
  | { kind: 'ended' }
  | { kind: 'no-access' };

/**
 * What the form shows after the create. No answer, a 5xx and a 201 with a bad body: the account
 * may exist (L2), so the person must look in the list before a second try.
 */
export function createOutcome(
  result: Call<{ id: string; initialPassword: string; firstPasswordExpiresAt: string }>,
): CreateOutcome {
  if (result.status === 'ok') {
    const { id, initialPassword, firstPasswordExpiresAt } = result.value;
    return { kind: 'created', id, password: initialPassword, expiresAt: firstPasswordExpiresAt };
  }
  if (result.status === 'failed') return { kind: 'maybe-exists' };
  const { http, code } = result;
  if (http >= 500 || http === 201) return { kind: 'maybe-exists' };
  if (http === 409 && code === 'staff_email_taken') {
    return { kind: 'field-error', field: 'email', message: STAFF_TEXT.new.emailTaken };
  }
  if (http === 422 && code === 'invalid_role') {
    return { kind: 'field-error', field: 'role', message: STAFF_TEXT.new.errors.role };
  }
  if (http === 422 && code === 'reason_required') {
    const message = STAFF_TEXT.formErrors.reason_required;
    return { kind: 'field-error', field: 'reason', message };
  }
  if (http === 400) return { kind: 'check' };
  if (http === 401) return { kind: 'ended' };
  if (http === 403) return { kind: 'no-access' };
  return { kind: 'not-created' };
}
