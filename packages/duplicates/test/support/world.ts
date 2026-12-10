// The world of the store and search tests of @prb/duplicates: one PostgreSQL server (state A of
// R1-03 with all central files), a Kysely of prb_app on prb_central, and SQL seeds of the
// candidate accounts, their profiles and 1 staff account, as the superuser with the test actor.
// The candidates are C1 to C10 of the test-case file of R1-08 (synthetic data).
import { randomBytes, randomUUID } from 'node:crypto';
import type { AuditContext } from '@prb/audit';
import { startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import type { Kysely } from 'kysely';
import type pg from 'pg';

export const CENTRAL = 'prb_central';
// T0 of the test-case file.
export const T0 = new Date('2026-12-09T10:00:00.000Z');

export const SYSTEM_CONTEXT: AuditContext = {
  actorId: 'test-seed',
  actorRole: 'system',
  action: 'test.seed',
  objectType: 'duplicate_entry',
  ip: null,
};

// The mother of each candidate (the test-case file: each save of the father has the mother
// MITA MONDAL).
export const MOTHER = 'MITA MONDAL';

export type CandidateName = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9' | 'C10';

export const CANDIDATES: Record<
  CandidateName,
  { name: string; dateOfBirth: string; mobile: string; father: string; mother: string }
> = {
  C1: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500001',
    father: 'SUBRATA MONDAL',
    mother: MOTHER,
  },
  C2: {
    name: 'ANANYA MANDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500011',
    father: 'SUBRATA MANDAL',
    mother: MOTHER,
  },
  C3: {
    name: 'SK. RAHAMAN',
    dateOfBirth: '1999-01-31',
    mobile: '9876500002',
    father: 'ABDUL KARIM',
    mother: MOTHER,
  },
  C4: {
    name: 'SHAIKH RAHMAN',
    dateOfBirth: '1999-01-31',
    mobile: '9876500003',
    father: 'ABDUL KARIM',
    mother: MOTHER,
  },
  C5: {
    name: 'RIYA GHOSH',
    dateOfBirth: '2003-08-14',
    mobile: '9876500005',
    father: 'SUBRATA MONDAL',
    mother: MOTHER,
  },
  C6: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-15',
    mobile: '9876500006',
    father: 'SUBRATA MONDAL',
    mother: MOTHER,
  },
  C7: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500007',
    father: 'TAPAS GHOSH',
    mother: MOTHER,
  },
  C8: {
    name: 'অনন্যা মণ্ডল',
    dateOfBirth: '2003-08-14',
    mobile: '9876500008',
    father: 'সুব্রত মণ্ডল',
    mother: MOTHER,
  },
  C9: {
    name: 'অনন্যা মন্ডল',
    dateOfBirth: '2003-08-14',
    mobile: '9876500009',
    father: 'সূব্রত মন্ডল',
    mother: MOTHER,
  },
  C10: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500010',
    father: 'SUBRATA MONDAL',
    mother: MOTHER,
  },
};

export interface DuplicatesWorld {
  pg: AuditWorld;
  db: Kysely<unknown>; // prb_app on prb_central
}

export async function startDuplicatesWorld(): Promise<DuplicatesWorld> {
  const pg = await startAuditWorld();
  await pg.stateA();
  return { pg, db: pg.appDb(CENTRAL, 4) };
}

// State A again and a new Kysely of prb_app. stateA destroys the old Kysely.
export async function resetDuplicatesWorld(world: DuplicatesWorld): Promise<void> {
  await world.pg.stateA();
  world.db = world.pg.appDb(CENTRAL, 4);
}

// A random text of the Argon2id form (PHC text), made at run time. No password verifies it.
export function fakeHash(): string {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`;
}

// begin, the test actor, fn, commit (as the superuser).
export async function asAdmin<T>(
  world: DuplicatesWorld,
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

// Adds the account of the candidate, and its profile with the father and the mother of its row
// unless father is false. values.mother null: the profile has no mother's name. The registration
// number has the number of the candidate. Returns the account ID.
export async function seedCandidate(
  world: DuplicatesWorld,
  name: CandidateName,
  options: {
    father?: boolean;
    values?: { name?: string; father?: string; mother?: string | null; dateOfBirth?: string };
  } = {},
): Promise<string> {
  const row = CANDIDATES[name];
  const id = randomUUID();
  const number = name.slice(1).padStart(7, '0');
  await asAdmin(world, async (admin) => {
    await admin.query(
      'insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, now(), now(), now())',
      [
        id,
        `WBPRB26R${number}`,
        options.values?.name ?? row.name,
        options.values?.dateOfBirth ?? row.dateOfBirth,
        row.mobile,
        `${name.toLowerCase()}@example.test`,
        fakeHash(),
      ],
    );
    if (options.father !== false) {
      await admin.query(
        'insert into candidate_profile (account_id, version, father_name, mother_name) values ($1, 1, $2, $3)',
        [
          id,
          options.values?.father ?? row.father,
          options.values?.mother === undefined ? row.mother : options.values.mother,
        ],
      );
    }
  });
  return id;
}

// 5,000 more accounts with the dates of birth 1990-01-01 plus n days (none is 2003-08-14), each
// with a profile, a father's name and a mother's name: 1 statement.
export async function seedMany(world: DuplicatesWorld): Promise<void> {
  await asAdmin(world, (admin) =>
    admin.query(
      "with n as (select g as n from pg_catalog.generate_series(0, 5000) g where date '1990-01-01' + g <> date '2003-08-14'), a as (insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) select gen_random_uuid(), 'WBPRB26R' || lpad((100000 + n.n)::text, 7, '0'), 'PERSON NUMBER', date '1990-01-01' + n.n, (7000000000 + n.n)::text, 'p' || n.n || '@example.test', $1, now(), now(), now() from n returning id) insert into candidate_profile (account_id, version, father_name, mother_name) select a.id, 1, 'FATHER NUMBER', 'MOTHER NUMBER' from a",
      [fakeHash()],
    ),
  );
}

// 1 active staff account (SA1). Returns its ID.
export async function seedStaff(world: DuplicatesWorld): Promise<string> {
  const id = randomUUID();
  await asAdmin(world, (admin) =>
    admin.query(
      "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, 'sa1@prb.example.test', 'Staff One', 'super_admin', 'active', $2, false, now(), now())",
      [id, fakeHash()],
    ),
  );
  return id;
}

// The rows of 1 query of a superuser client on prb_central.
export async function adminRows<R>(
  world: DuplicatesWorld,
  run: (admin: pg.Client) => Promise<{ rows: R[] }>,
): Promise<R[]> {
  return withAdmin(world.pg, CENTRAL, async (admin) => (await run(admin)).rows);
}

export interface ChangeRow {
  table_name: string;
  operation: string;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

export async function maxChangeId(world: DuplicatesWorld): Promise<number> {
  const rows = await adminRows(world, (admin) =>
    admin.query<{ n: number }>('select coalesce(max(id), 0)::int as n from audit_change'),
  );
  return rows[0]?.n ?? 0;
}

// The audit_change rows with an id above `after`, in order (the tables of the duplicate check).
export async function changesAfter(world: DuplicatesWorld, after: number): Promise<ChangeRow[]> {
  return adminRows(world, (admin) =>
    admin.query<ChangeRow>(
      "select table_name, operation, old_row, new_row from audit_change where id > $1 and table_name in ('duplicate_entry', 'candidate_link') order by id",
      [after],
    ),
  );
}
