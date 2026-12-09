// The staff password hasher: Argon2id of @prb/accounts with the settings of the admin group. It
// has the shape of the hasher of the candidate runtime (a staff copy, not a shared module).
import { randomBytes } from 'node:crypto';
import { hashPassword, needsRehash, verifyPassword } from '@prb/accounts';
import type { Argon2Params } from '@prb/accounts';

export interface StaffPasswordHasher {
  hash(password: string): Promise<string>;
  verify(stored: string, password: string): Promise<boolean>;
  needsRehash(stored: string): boolean;
  dummyHash: string; // made 1 time; a login with no account verifies it
}

const DUMMY_PASSWORD_BYTES = 32;

// The dummy hash is the hash of 32 random bytes that nobody knows: a login with no account
// verifies it, so the work is the same as for an account.
export async function createStaffPasswordHasher(
  params: Argon2Params,
): Promise<StaffPasswordHasher> {
  const dummyHash = await hashPassword(
    randomBytes(DUMMY_PASSWORD_BYTES).toString('base64url'),
    params,
  );
  return {
    hash: (password) => hashPassword(password, params),
    verify: (stored, password) => verifyPassword(stored, password),
    needsRehash: (stored) => needsRehash(stored, params),
    dummyHash,
  };
}
