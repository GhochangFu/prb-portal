// The subject of the staff password reset (R1-45): the limit sets and the OTP service know a reset
// only by this subject, a keyed hash of the normal e-mail. Redis never holds the e-mail.
import { createHmac } from 'node:crypto';
import { NotifyError, normalizeRecipient } from '@prb/notify';
import { StaffRuleError, normalizeStaffEmail } from '@prb/staff';

// The normal form of the e-mail for the reset, or undefined when the text is not an e-mail that
// normalizeStaffEmail (@prb/staff) and normalizeRecipient('email', ...) (@prb/notify) both accept.
export function resetEmail(text: string): string | undefined {
  try {
    return normalizeRecipient('email', normalizeStaffEmail(text));
  } catch (error) {
    if (error instanceof StaffRuleError || error instanceof NotifyError) return undefined;
    throw error;
  }
}

// 'reset:' + HMAC-SHA256(hmacKey, email) in hex. email is a value of resetEmail.
export function resetSubject(hmacKey: string, email: string): string {
  return `reset:${createHmac('sha256', hmacKey).update(`staff-reset:${email}`).digest('hex')}`;
}
