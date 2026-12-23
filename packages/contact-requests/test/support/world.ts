// The world of the store tests of @prb/contact-requests: one PostgreSQL server (state A of R1-03
// with all central files), a Kysely of prb_app on prb_central, and SQL seeds of the candidates and
// the staff accounts, as the superuser with the test actor (synthetic data).
import { randomBytes, randomUUID } from 'node:crypto';
import type { AuditContext } from '@prb/audit';
import { seedCandidateAccount, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import type { Kysely } from 'kysely';
import type pg from 'pg';

export const CENTRAL = 'prb_central';

export const SYSTEM_CONTEXT: AuditContext = {
  actorId: 'test-seed',
  actorRole: 'system',
  action: 'test.seed',
  objectType: 'contact_request',
  ip: null,
};

export interface ContactWorld {
  pg: AuditWorld;
  db: Kysely<unknown>; // prb_app on prb_central
}

export async function startContactWorld(): Promise<ContactWorld> {
  const pg = await startAuditWorld();
  await pg.stateA();
  return { pg, db: pg.appDb(CENTRAL, 4) };
}

// State A again and a new Kysely of prb_app. stateA destroys the old Kysely.
export async function resetContactWorld(world: ContactWorld): Promise<void> {
  await world.pg.stateA();
  world.db = world.pg.appDb(CENTRAL, 4);
}

// begin, the test actor, fn, commit (as the superuser).
export async function asAdmin<T>(
  world: ContactWorld,
  fn: (admin: pg.Client) => Promise<T>,
): Promise<T> {
  return withAdmin(world.pg, CENTRAL, async (admin) => {
    await admin.query('begin');
    try {
      await admin.query(
        "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
      );
      const result = await fn(admin);
      await admin.query('commit');
      return result;
    } catch (error) {
      await admin.query('rollback').catch(() => undefined);
      throw error;
    }
  });
}

// 1 candidate account. Returns its ID.
export async function seedCandidate(
  world: ContactWorld,
  input: { mobile: string; email: string },
): Promise<string> {
  return (await seedCandidateAccount(world.pg, input)).id;
}

// 1 staff account (prb_admin). No password verifies the random hash. Returns its ID.
export async function seedStaff(
  world: ContactWorld,
  email: string,
  status: 'active' | 'disabled' = 'active',
): Promise<string> {
  const id = randomUUID();
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  await asAdmin(world, (admin) =>
    admin.query(
      "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', 'prb_admin', $3, $4, false, now(), now())",
      [id, email, status, `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`],
    ),
  );
  return id;
}
