// The login text: a mobile number or a registration number.
import { NotifyError, normalizeRecipient } from '@prb/notify';
import { AccountRuleError } from '../errors.js';
import { REGISTRATION_NO_PATTERN } from '../registration-number.js';

const LOGIN_MAX = 30;

export type LoginId =
  | { kind: 'mobile'; mobile: string } // the 10 digits
  | { kind: 'registration_no'; registrationNo: string }; // capital letters

// The normal mobile number, or null when the text is not a mobile number.
function mobileOf(value: string): string | null {
  try {
    return normalizeRecipient('sms', value);
  } catch (error) {
    if (error instanceof NotifyError) return null;
    throw error;
  }
}

// Throws AccountRuleError('invalid_login').
export function parseLogin(value: unknown): LoginId {
  if (typeof value !== 'string' || value.length > LOGIN_MAX) {
    throw new AccountRuleError('invalid_login');
  }
  const mobile = mobileOf(value);
  if (mobile !== null) return { kind: 'mobile', mobile };
  const registrationNo = value.replace(/[a-z]/g, (letter) => letter.toUpperCase());
  if (!REGISTRATION_NO_PATTERN.test(registrationNo)) throw new AccountRuleError('invalid_login');
  return { kind: 'registration_no', registrationNo };
}

// The text of a login for a key or a mask: the 10 digits or the registration number.
export function loginText(login: LoginId): string {
  return login.kind === 'mobile' ? login.mobile : login.registrationNo;
}
