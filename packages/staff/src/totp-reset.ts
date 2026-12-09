// The break-glass 2FA reset of a super admin (R1-07, owner change 1): the command
// reset-super-admin-2fa. 1 withAudit transaction with the actor system: the TOTP secret goes and
// each unused recovery code is marked as used (clearTotp). The password and the status do not
// change. The command has no Redis: StaffGuard ends each session of an account with no 2FA at its
// next request. At the next login the person enrols the authenticator again.
import { withAudit } from '@prb/audit';
import type { Kysely } from 'kysely';
import {
  STAFF_OBJECT_TYPE,
  clearTotp,
  findStaffByEmail,
  findStaffById,
  lockSuperAdmins,
} from './store.js';

export const TOTP_RESET_CLI_ACTION = 'staff.totp_reset_cli';

export type StaffTotpResetCode =
  'staff_not_found' | 'not_super_admin' | 'staff_not_active' | 'no_change';

// The command changes nothing. The code is fixed text and never holds the e-mail.
export class StaffTotpResetError extends Error {
  constructor(readonly code: StaffTotpResetCode) {
    super(code);
    this.name = 'StaffTotpResetError';
  }
}

// email is the normal form (normalizeStaffEmail). Throws StaffTotpResetError.
export async function resetSuperAdminTotp(
  db: Kysely<unknown>,
  input: { email: string; now: Date },
): Promise<{ id: string }> {
  const found = await findStaffByEmail(db, input.email);
  if (found === undefined) throw new StaffTotpResetError('staff_not_found');
  const { id } = found;
  await withAudit(
    db,
    {
      actorId: null,
      actorRole: 'system',
      ip: null,
      action: TOTP_RESET_CLI_ACTION,
      objectType: STAFF_OBJECT_TYPE,
      objectId: id,
    },
    async (trx) => {
      // The same lock as a disable or a role change: the checks below stay true to the commit.
      await lockSuperAdmins(trx);
      const account = await findStaffById(trx, id);
      if (account === undefined) throw new StaffTotpResetError('staff_not_found');
      if (account.role !== 'super_admin') throw new StaffTotpResetError('not_super_admin');
      if (account.status !== 'active') throw new StaffTotpResetError('staff_not_active');
      if (account.totpSecretEnc === null && account.totpEnabledAt === null) {
        throw new StaffTotpResetError('no_change');
      }
      if (!(await clearTotp(trx, { id, now: input.now }))) {
        throw new Error('staff_totp_not_cleared');
      }
    },
  );
  return { id };
}
