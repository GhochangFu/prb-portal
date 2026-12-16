// The world of the tests of @prb/holds: 1 PostgreSQL server (state A of R1-03 with all files:
// prb_central and the drives drive_a and drive_b), a Kysely of prb_app on prb_central and on
// drive_a, and SQL seeds as the superuser with the test actor: candidate accounts, 1 staff account,
// submitted application rows and hold rows. All data is synthetic.
import { randomBytes, randomUUID } from 'node:crypto';
import type { AuditActorContext, AuditContext } from '@prb/audit';
import { driveDb, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql, type Kysely, type Transaction } from 'kysely';
import type pg from 'pg';

export const CENTRAL = 'prb_central';
export const DRIVE = driveDb('drive_a');
// T1 of the submit world (R1-16): 2024-03-10 12:00 IST.
export const T1 = new Date('2024-03-10T06:30:00.000Z');
export const at = (seconds: number): Date => new Date(T1.getTime() + seconds * 1000);

// The actor of a rule step (the worker or the test).
export const SYSTEM: AuditActorContext = { actorId: null, actorRole: 'system', ip: null };
export const SEED_CONTEXT: AuditContext = {
  actorId: 'test-seed',
  actorRole: 'system',
  action: 'test.seed',
  ip: null,
};

export interface HoldsWorld {
  pg: AuditWorld;
  central: Kysely<unknown>; // prb_app on prb_central
  drive: Kysely<unknown>; // prb_app on prb_drive_drive_a
}

export async function startHoldsWorld(): Promise<HoldsWorld> {
  const pg = await startAuditWorld();
  await pg.stateA();
  return { pg, central: pg.appDb(CENTRAL, 4), drive: pg.appDb(DRIVE, 4) };
}

// State A again and new Kyselys of prb_app. stateA destroys the old ones.
export async function resetHoldsWorld(world: HoldsWorld): Promise<void> {
  await world.pg.stateA();
  world.central = world.pg.appDb(CENTRAL, 4);
  world.drive = world.pg.appDb(DRIVE, 4);
}

function fakeHash(): string {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`;
}

// begin, the test actor, fn, commit (as the superuser).
export async function asAdmin<T>(
  world: HoldsWorld,
  database: string,
  fn: (admin: pg.Client) => Promise<T>,
): Promise<T> {
  return withAdmin(world.pg, database, async (admin) => {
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

let accounts = 0;

// 1 candidate account in prb_central. Returns its ID.
export async function seedAccount(world: HoldsWorld): Promise<string> {
  accounts += 1;
  const id = randomUUID();
  const n = String(accounts).padStart(7, '0');
  await asAdmin(world, CENTRAL, (admin) =>
    admin.query(
      "insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values ($1, $2, 'ANANYA MONDAL', '2003-08-14', $3, $4, $5, now(), now(), now())",
      [id, `WBPRB26R${n}`, `98765${n.slice(2)}`, `c${n}@example.test`, fakeHash()],
    ),
  );
  return id;
}

// 1 active staff account (SA1). Returns its ID.
export async function seedStaff(world: HoldsWorld): Promise<string> {
  const id = randomUUID();
  await asAdmin(world, CENTRAL, (admin) =>
    admin.query(
      "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', 'super_admin', 'active', $3, false, now(), now())",
      [id, `sa-${id.slice(0, 8)}@prb.example.test`, fakeHash()],
    ),
  );
  return id;
}

let applications = 0;

export interface SeededApp {
  id: string;
  applicationNo: string;
}

// The values of 1 submitted application row with each column of application_submitted_check.
// The fee agrees with application_fee_payment_check.
export function appValues(
  candidateId: string,
  state: string,
  paymentState: string,
  submittedAt: Date,
): unknown[] {
  applications += 1;
  const no = `TN24${String(applications).padStart(6, '0')}`;
  const fee = paymentState === 'not_required' ? '0.00' : '170.00';
  return [no, candidateId, state, fee, paymentState, submittedAt];
}

// 1 submitted application row in drive_a, inserted as the superuser.
export async function seedApp(
  world: HoldsWorld,
  candidateId: string,
  state: string,
  paymentState: string,
  submittedAt: Date,
): Promise<SeededApp> {
  const values = appValues(candidateId, state, paymentState, submittedAt);
  const result = await asAdmin(world, DRIVE, (admin) =>
    admin.query<{ id: string; application_no: string }>(
      'insert into application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, \'Test Name\', $2, $3, $4::numeric, $5, 1, \'t_nofee_2024.v1\', \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, $6::timestamptz) returning id::text as id, application_no',
      values,
    ),
  );
  const row = result.rows[0];
  if (row === undefined) throw new Error('no row');
  return { id: row.id, applicationNo: row.application_no };
}

// 1 open hold row in drive_a, inserted as the superuser. Returns its ID.
export async function seedHold(
  world: HoldsWorld,
  applicationId: string,
  validApplicationId: string,
  heldAt: Date,
  trigger = 'submit',
): Promise<string> {
  const id = randomUUID();
  await asAdmin(world, DRIVE, (admin) =>
    admin.query(
      'insert into application_hold (id, application_id, valid_application_id, trigger, held_at) values ($1, $2, $3, $4, $5)',
      [id, applicationId, validApplicationId, trigger, heldAt],
    ),
  );
  return id;
}

// The rows of 1 query of a superuser client.
export async function adminRows<R extends pg.QueryResultRow>(
  world: HoldsWorld,
  database: string,
  run: (admin: pg.Client) => Promise<pg.QueryResult<R>>,
): Promise<R[]> {
  return withAdmin(world.pg, database, async (admin) => (await run(admin)).rows);
}

// The same row inserted in an open transaction of prb_app (the caller gives the actor).
export async function insertAppIn(
  trx: Transaction<unknown>,
  candidateId: string,
  submittedAt: Date,
): Promise<SeededApp> {
  const [no, candidate, state, fee, paymentState, time] = appValues(
    candidateId,
    'submitted',
    'not_required',
    submittedAt,
  );
  const result = await sql<{ id: string; application_no: string }>`insert into application
      (application_no, name, candidate_id, state, fee, payment_state, config_version,
        rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at)
    values (${no}, 'Test Name', ${candidate}, ${state}, ${fee}::numeric, ${paymentState}, 1,
      't_nofee_2024.v1', '{"name":"x"}'::jsonb, 'Kolkata',
      '{"set":"constable2024","items":["a"]}'::jsonb, '["name"]'::jsonb,
      '{"photo":{"textVersion":1},"signature":{"textVersion":1}}'::jsonb, ${time}::timestamptz)
    returning id::text as id, application_no`.execute(trx);
  const row = result.rows[0];
  if (row === undefined) throw new Error('no row');
  return { id: row.id, applicationNo: row.application_no };
}
