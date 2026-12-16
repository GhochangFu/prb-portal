// The masks of the result list of the helpdesk search (R1-25, owner Q2). The detail shows the full
// values.
import { maskStaffEmail } from '@prb/staff';

// '9876543210' gives '98XXXXX210': digits 1 and 2, 5 X, digits 8 to 10. A local copy: the mask of
// @prb/notify (6 stars, for a log line) has another form, and the one of the portal is in an app.
export function maskMobile(mobile: string): string {
  return `${mobile.slice(0, 2)}XXXXX${mobile.slice(-3)}`;
}

// 'ananya@example.com' gives 'an***@example.com': the first 2 code points of the local part (1
// when it has 1), '***@', the domain. The function of @prb/staff has this exact form.
export function maskEmail(email: string): string {
  return maskStaffEmail(email);
}
