// The rule of the access to the admin group (R1-07). The login (step 1, step 2, the enrolment) and
// StaffGuard (each request with a session) use the same rule.
import type { StaffAccount } from '@prb/staff';

// The account can log in to the admin group: it is active, and its role is not vle_operator (design
// §5.1: the VLE requests are in the candidate group). Step 2, the enrolment and StaffGuard check it
// again: the status or the role can change after step 1.
export function canLogIn(account: StaffAccount | undefined): account is StaffAccount {
  return account?.status === 'active' && account.role !== 'vle_operator';
}
