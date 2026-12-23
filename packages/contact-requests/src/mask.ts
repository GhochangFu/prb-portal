// The masks of the contact values and the audit values of a request (R1-105).
import { maskStaffEmail } from '@prb/staff';
import type { ContactRequest } from './rules.js';

// '9876500001' gives '98XXXXX001': digits 1 and 2, 5 X, digits 8 to 10 (the form of the helpdesk).
export function maskMobile(mobile: string): string {
  return `${mobile.slice(0, 2)}XXXXX${mobile.slice(-3)}`;
}

// 'a1@example.test' gives 'a1***@example.test': the first 2 code points of the local part (1 when
// it has 1), '***@', the domain. '' (a legacy account with no e-mail address) gives ''.
export function maskEmail(email: string): string {
  return email === '' ? '' : maskStaffEmail(email);
}

// The old and the new value of an audit event: only the values that the request changes, masked,
// and the kind of the proof. No proof reference and no reason.
export function requestAuditValue(request: ContactRequest): {
  old: Record<string, string>;
  new: Record<string, string>;
} {
  const before: Record<string, string> = {};
  const after: Record<string, string> = {};
  if (request.newMobile !== null) {
    before.mobile = maskMobile(request.oldMobile);
    after.mobile = maskMobile(request.newMobile);
  }
  if (request.newEmail !== null) {
    before.email = maskEmail(request.oldEmail);
    after.email = maskEmail(request.newEmail);
  }
  after.proofKind = request.proofKind;
  return { old: before, new: after };
}
