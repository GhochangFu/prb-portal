// The break-glass 2FA reset of a super admin (R1-07, owner change 1): the command
// reset-super-admin-2fa. 1 withAudit transaction with the actor system: the TOTP secret goes and
// each unused recovery code is marked as used (clearTotp). The password and the status do not
// change. StaffGuard ends each session of an account with no 2FA at its next request. At the next
// login the person enrols the authenticator again.
// Since the owner review of 2026-12-16 the command also clears the login limit of the account in
// Redis (the account counter, each pair delay, the audit marks and the second-factor lock): else
// the last super admin can stay locked out. That clear writes 1 audit event staff.login_unlock
// (new_value {by:'totp_reset_cli'}, the actor system) first, as the unlock of the API. With no 2FA
// but a login limit, only the clear runs; with neither, the command gives no_change.
// Since R1-70 a removed 2FA also ends all trusted devices of the account in Redis (the keys and the
// script of the API), after the TOTP transaction and before the clear of the login limit. No new
// audit event: the end is a step of the change of staff.totp_reset_cli. When the TOTP transaction
// finds no 2FA after all checks passed (no_change, or only the clear of a login limit), the end
// runs too (an end can run again): a retry repairs an end that failed after the commit. A refusal
// (an unknown e-mail, another role, a disabled account) writes nothing in Redis.
import { withAudit } from '@prb/audit';
import type { Kysely } from 'kysely';
import type { StaffLoginUnlock } from './login-limit.js';
import type { StaffTrustRevoke } from './login-trust.js';
import {
  STAFF_OBJECT_TYPE,
  clearTotp,
  findStaffByEmail,
  findStaffById,
  lockSuperAdmins,
} from './store.js';

export const TOTP_RESET_CLI_ACTION = 'staff.totp_reset_cli';
export const LOGIN_UNLOCK_ACTION = 'staff.login_unlock';

export type StaffTotpResetCode =
  'staff_not_found' | 'not_super_admin' | 'staff_not_active' | 'no_change';

// The command changes nothing. The code is fixed text and never holds the e-mail. trustRevokedFor:
// at no_change, the account whose trusted devices ended (the repair, R1-70).
export class StaffTotpResetError extends Error {
  constructor(
    readonly code: StaffTotpResetCode,
    readonly trustRevokedFor?: string,
  ) {
    super(code);
    this.name = 'StaffTotpResetError';
  }
}

// The account has no 2FA but a login limit: the TOTP transaction rolls back and only the clear runs.
class NoTotp extends Error {}

export interface StaffTotpResetResult {
  id: string;
  totpReset: boolean; // the 2FA was removed (1 staff.totp_reset_cli)
  loginUnlock: boolean; // the login limit was cleared (1 staff.login_unlock)
  trustRevoked: boolean; // all trusted devices of the account ended (R1-70)
}

// email is the normal form (normalizeStaffEmail). login: the Redis of the login limit (no login:
// the 2FA only, for the store tests). trust: the end of the trusted devices (R1-70), after the TOTP
// transaction when the 2FA was removed or was already gone (no_change). Throws StaffTotpResetError,
// or the error of a step.
export async function resetSuperAdminTotp(
  db: Kysely<unknown>,
  input: { email: string; now: Date; login?: StaffLoginUnlock; trust?: StaffTrustRevoke },
): Promise<StaffTotpResetResult> {
  const found = await findStaffByEmail(db, input.email);
  if (found === undefined) throw new StaffTotpResetError('staff_not_found');
  const { id } = found;
  // Read before any change: a Redis that does not answer stops the command with no change.
  const held = input.login === undefined ? false : await input.login.held(id);
  let totpReset = true;
  try {
    await resetTotpOnce(db, id, input.now, held);
  } catch (error) {
    if (error instanceof StaffTotpResetError && error.code === 'no_change') {
      // The 2FA is already gone: the end runs again, so a retry repairs a failed end.
      if (input.trust === undefined) throw error;
      await input.trust.revokeAll(id);
      throw new StaffTotpResetError('no_change', id);
    }
    if (!(error instanceof NoTotp)) throw error;
    totpReset = false;
  }
  let trustRevoked = false;
  if (input.trust !== undefined) {
    await input.trust.revokeAll(id);
    trustRevoked = true;
  }
  if (input.login !== undefined && held) {
    await withAudit(
      db,
      {
        actorId: null,
        actorRole: 'system',
        ip: null,
        action: LOGIN_UNLOCK_ACTION,
        objectType: STAFF_OBJECT_TYPE,
        objectId: id,
        newValue: { by: 'totp_reset_cli' },
      },
      () => Promise.resolve(),
    );
    await input.login.clear(id);
  }
  return { id, totpReset, loginUnlock: held, trustRevoked };
}

// The TOTP transaction. With no 2FA: no_change, or NoTotp (a rollback) when a login limit is held.
async function resetTotpOnce(
  db: Kysely<unknown>,
  id: string,
  now: Date,
  held: boolean,
): Promise<void> {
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
        if (held) throw new NoTotp();
        throw new StaffTotpResetError('no_change');
      }
      if (!(await clearTotp(trx, { id, now }))) {
        throw new Error('staff_totp_not_cleared');
      }
    },
  );
}
