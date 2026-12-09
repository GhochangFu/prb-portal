// The world of the store tests: one PostgreSQL server (state A of R1-03 with the R1-06 and R1-07
// migrations and the drive kpsi26), a Kysely of prb_app on prb_central and the audit context of a
// test seed.
import { randomBytes, randomUUID } from 'node:crypto';
import type { AuditContext } from '@prb/audit';
import { withAudit } from '@prb/audit';
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import type { Kysely } from 'kysely';
import { insertStaffAccount, type StaffAccount, type StaffRole } from '../../src/index.js';

export const CENTRAL = 'prb_central';
export const DRIVE = 'kpsi26';
// T0 of the test-case file: 2026-12-08 15:30 IST.
export const T0 = new Date('2026-12-08T10:00:00.000Z');

export const SEED_CONTEXT: AuditContext = {
  actorId: null,
  actorRole: 'system',
  action: 'test.seed',
  objectType: 'staff_account',
  ip: null,
};

export interface StaffWorld {
  pg: AuditWorld;
  db: Kysely<unknown>; // prb_app on prb_central
}

export async function startStaffWorld(): Promise<StaffWorld> {
  const pg = await startAuditWorld();
  await pg.stateA(DRIVE);
  return { pg, db: pg.appDb(CENTRAL, 4) };
}

// A random text of the Argon2id form (PHC text), made at run time. No password verifies it.
export function fakeHash(): string {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`;
}

// A random text in the place of an encrypted TOTP secret, made at run time.
export function fakeSecretEnc(): string {
  return `v1.${randomBytes(48).toString('base64url')}`;
}

// A random keyed hash of a recovery code (64 lower-case hex digits), made at run time.
export function fakeCodeHash(): string {
  return randomBytes(32).toString('hex');
}

let counter = 0;

// A new e-mail address for each call: the tests share 1 database.
export function newEmail(prefix: string): string {
  counter += 1;
  return `${prefix}${String(counter)}@prb.example.test`;
}

// Adds an account with the store function in withAudit.
export async function seedStaff(
  world: StaffWorld,
  role: StaffRole,
  email: string = newEmail(role.replace('_', '')),
): Promise<StaffAccount> {
  return withAudit(world.db, SEED_CONTEXT, (trx) =>
    insertStaffAccount(trx, {
      id: randomUUID(),
      email,
      name: 'Staff Member',
      role,
      passwordHash: fakeHash(),
      firstPasswordExpiresAt: new Date(T0.getTime() + 259_200_000),
      now: T0,
    }),
  );
}
