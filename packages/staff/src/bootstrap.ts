// The first super admin (R1-07, lead 4): 1 withAudit transaction. The lock of the super admins
// (P9) makes 2 runs at the same time wait for each other, so only 1 run makes an account. The
// first password is new for each run and is only in the result: never in the audit rows (the
// trigger writes a marker in place of the hash) and never in an error. It is a one-time password
// that ends at firstPasswordExpiresAt (design §16). An active super admin whose first password
// ended can never log in: the run disables it in the same transaction and does not count it.
import { randomUUID } from 'node:crypto';
import { withAudit } from '@prb/audit';
import type { Kysely } from 'kysely';
import type { StaffRole } from './catalogue.js';
import { newFirstPassword } from './first-password.js';
import type { StaffPasswordHasher } from './password-hasher.js';
import {
  STAFF_OBJECT_TYPE,
  countUsableSuperAdmins,
  disableExpiredSuperAdmins,
  insertStaffAccount,
  lockSuperAdmins,
} from './store.js';

export const BOOTSTRAP_ACTION = 'staff.bootstrap_super_admin';

// An active super admin that can log in exists: the command makes no account.
export class StaffBootstrapError extends Error {
  readonly code = 'super_admin_exists';

  constructor() {
    super('super_admin_exists');
    this.name = 'StaffBootstrapError';
  }
}

// email and name are the normal forms (normalizeStaffEmail, normalizeStaffName). Throws
// StaffBootstrapError, or StaffConflictError ('email') of the store.
export async function bootstrapSuperAdmin(
  db: Kysely<unknown>,
  input: {
    email: string;
    name: string;
    hasher: StaffPasswordHasher;
    firstPasswordExpiresAt: Date;
    now: Date;
  },
): Promise<{ id: string; firstPassword: string }> {
  const id = randomUUID();
  const role: StaffRole = 'super_admin';
  const firstPassword = newFirstPassword();
  const passwordHash = await input.hasher.hash(firstPassword);
  await withAudit(
    db,
    {
      actorId: null,
      actorRole: 'system',
      ip: null,
      action: BOOTSTRAP_ACTION,
      objectType: STAFF_OBJECT_TYPE,
      objectId: id,
      newValue: { email: input.email, name: input.name, role },
    },
    async (trx) => {
      await lockSuperAdmins(trx);
      if ((await countUsableSuperAdmins(trx, input.now)) > 0) throw new StaffBootstrapError();
      await disableExpiredSuperAdmins(trx, input.now);
      await insertStaffAccount(trx, {
        id,
        email: input.email,
        name: input.name,
        role,
        passwordHash,
        firstPasswordExpiresAt: input.firstPasswordExpiresAt,
        now: input.now,
      });
    },
  );
  return { id, firstPassword };
}
