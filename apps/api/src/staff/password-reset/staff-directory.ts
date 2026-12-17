// The staff recipient directory of the password reset (R1-45, planner decision P4): the OTP service
// sends a reset code only to the e-mail of an account that can reset. It uses the pool of the staff
// runtime (the login prb_app already reads staff_account). The answer never goes to the caller of
// the route: the route gives the same answer for each e-mail.
import type { RecipientDirectory } from '@prb/notify';
import { findStaffByEmail, type StaffAccount } from '@prb/staff';
import type { Kysely } from 'kysely';
import { canLogIn } from '../access-rule.js';

// true: the account is active, its role is not vle_operator (canLogIn) and its 2FA is active. An
// account with no 2FA cannot reset: the e-mail alone must not give a full account.
export function canResetStaffPassword(account: StaffAccount | undefined): account is StaffAccount {
  return canLogIn(account) && account.totpEnabledAt !== null;
}

// hasAccount gives true only for the channel 'email' and an account that canResetStaffPassword.
// recipient is the normal form (resetEmail).
export function createStaffRecipientDirectory(db: Kysely<unknown>): RecipientDirectory {
  return {
    async hasAccount({ channel, recipient }) {
      if (channel !== 'email') return false;
      return canResetStaffPassword(await findStaffByEmail(db, recipient));
    },
  };
}
