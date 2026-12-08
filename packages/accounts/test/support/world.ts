// The world of the store and directory tests: one PostgreSQL server (state A of R1-03 with the
// R1-06 migration), a Kysely of prb_app on prb_central and the audit context of a registration.
import type { AuditContext } from '@prb/audit';
import { withAudit } from '@prb/audit';
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import { testPassword } from '@prb/testing';
import type { Kysely } from 'kysely';
import { hashPassword, insertAccount, type CandidateAccount } from '../../src/index.js';
import type { Argon2Params } from '../../src/index.js';

export const CENTRAL = 'prb_central';
// T0 of the test-case file: 2026-12-08 15:30 IST.
export const T0 = new Date('2026-12-08T10:00:00.000Z');
export const PARAMS: Argon2Params = { memoryKib: 19456, timeCost: 2, parallelism: 1 };
export const P1 = testPassword('candidate');
export const P2 = testPassword('candidate');

export const REGISTER_CONTEXT: AuditContext = {
  actorId: null,
  actorRole: 'anonymous',
  action: 'account.register',
  objectType: 'candidate_account',
  ip: '203.0.113.7',
};

export interface AccountSpec {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  password: string;
}

export const A1: AccountSpec = {
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
  password: P1,
};
export const A2: AccountSpec = {
  name: 'SK. RAHAMAN',
  dateOfBirth: '1999-01-31',
  mobile: '9876500002',
  email: 'rahaman@example.test',
  password: P2,
};

export interface AccountsWorld {
  pg: AuditWorld;
  db: Kysely<unknown>; // prb_app on prb_central
}

export async function startAccountsWorld(): Promise<AccountsWorld> {
  const pg = await startAuditWorld();
  await pg.stateA();
  return { pg, db: pg.appDb(CENTRAL) };
}

// State A again (a new sequence) and a new Kysely of prb_app. stateA destroys the old Kysely.
export async function resetAccountsWorld(world: AccountsWorld): Promise<void> {
  await world.pg.stateA();
  world.db = world.pg.appDb(CENTRAL);
}

// Adds an account with the store function in withAudit, as the registration does.
export async function seedAccount(
  world: AccountsWorld,
  spec: AccountSpec,
  now: Date = T0,
): Promise<CandidateAccount> {
  const passwordHash = await hashPassword(spec.password, PARAMS);
  return withAudit(world.db, REGISTER_CONTEXT, (trx) =>
    insertAccount(trx, {
      name: spec.name,
      dateOfBirth: spec.dateOfBirth,
      mobile: spec.mobile,
      email: spec.email,
      passwordHash,
      now,
    }),
  );
}
