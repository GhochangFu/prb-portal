// R1-116 central migration 0036_candidate_staff_lock: the staff lock of a candidate account. Only the
// login of the admin group (prb_admin) writes it, and a trigger keeps its state whole. packages/db
// has no API: the rows are made by SQL with the test actor.
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrateCentral } from '../src/index.js';
import { a1, a2, fakeHash, insertWith } from './support/accounts.js';
import { withTestActor } from './support/actor.js';
import { withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { createLogin } from './support/sql.js';
import {
  ADMIN_PASSWORD,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  SQL_USER_1,
  startWorld,
  type World,
} from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATION = '0036_candidate_staff_lock';
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };
const ADMIN = { user: 'prb_admin', password: ADMIN_PASSWORD };
const OTP_DIR = { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD };
const T0 = '2026-12-28T06:30:00.000Z';
const T1 = '2026-12-28T06:31:00.000Z';
const REASON = 'False contact change, ticket 5120';

// 1 statement with a fixed text (design §16).
type Run = (client: pg.Client) => Promise<pg.QueryResult<Record<string, unknown>>>;
const LOCK =
  (values: unknown[]): Run =>
  (c) =>
    c.query(
      'update candidate_account set staff_locked_at = $2, staff_locked_by = $3, staff_lock_reason = $4, staff_access_ended_at = $5 where id = $1',
      values,
    );
const UNLOCK =
  (values: unknown[]): Run =>
  (c) =>
    c.query(
      'update candidate_account set staff_locked_at = null, staff_locked_by = null, staff_lock_reason = null, staff_access_ended_at = $2 where id = $1',
      values,
    );
const setLockedAt =
  (values: unknown[]): Run =>
  (c) =>
    c.query('update candidate_account set staff_locked_at = $2 where id = $1', values);
const setLockedBy =
  (values: unknown[]): Run =>
  (c) =>
    c.query('update candidate_account set staff_locked_by = $2 where id = $1', values);
const setReason =
  (values: unknown[]): Run =>
  (c) =>
    c.query('update candidate_account set staff_lock_reason = $2 where id = $1', values);
const setEnded =
  (values: unknown[]): Run =>
  (c) =>
    c.query('update candidate_account set staff_access_ended_at = $2 where id = $1', values);
const readState =
  (id: string): Run =>
  (c) =>
    c.query(
      'select staff_locked_at, staff_locked_by::text as staff_locked_by, staff_lock_reason, staff_access_ended_at from candidate_account where id = $1',
      [id],
    );
const NOT_LOCKED = {
  staff_locked_at: null,
  staff_locked_by: null,
  staff_lock_reason: null,
  staff_access_ended_at: null,
};

let world: World;
let staffId: string;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

async function seedStaff(client: pg.Client): Promise<string> {
  const id = randomUUID();
  await client.query(
    "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, 'sa1@prb.example.test', 'SUPER ADMIN', 'super_admin', 'active', $2, false, now(), now())",
    [id, fakeHash()],
  );
  return id;
}

async function seed(account = a1()): Promise<string> {
  await withLogin(world, MIGRATOR, CENTRAL, (client) =>
    withTestActor(client, async () => {
      staffId = await seedStaff(client);
      await insertWith(client, account);
    }),
  );
  return account.id;
}

const stateOf = (id: string): Promise<Record<string, unknown> | undefined> =>
  withAdmin(world, CENTRAL, async (c) => (await readState(id)(c)).rows[0]);

// The SQLSTATE and all text of a refused statement.
async function failure(run: Promise<unknown>): Promise<{ code: unknown; text: string }> {
  const error = await rejection(run);
  const message = error instanceof Error ? error.message : '';
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '?';
  return { code, text: `${message} ${JSON.stringify(error)}` };
}

const asAdmin = (run: Run): Promise<unknown> =>
  withLogin(world, ADMIN, CENTRAL, (c) => withTestActor(c, () => run(c)));

describe('R1-116 the staff lock in the database', () => {
  beforeEach(async () => {
    await world.stateC();
  });

  it('TC-R1-116-01 only prb_admin writes the lock, and prb_app reads it', async () => {
    const id = await seed();
    await withAdmin(world, 'postgres', async (admin) => {
      const found = await admin.query("select 1 from pg_roles where rolname = 'sql_user_1'");
      if (found.rows.length === 0) await createLogin(admin, SQL_USER_1, 'prb_read');
      await admin.query('grant connect on database prb_central to sql_user_1');
    });
    const writes: [string, Run][] = [
      ['the lock', LOCK([id, T0, staffId, REASON, T0])],
      ['the unlock', UNLOCK([id, T1])],
      ['staff_locked_at', setLockedAt([id, T0])],
      ['staff_locked_by', setLockedBy([id, staffId])],
      ['staff_lock_reason', setReason([id, REASON])],
      ['staff_access_ended_at', setEnded([id, T0])],
    ];
    const refused = async (label: string): Promise<void> => {
      const before = await stateOf(id);
      for (const login of [APP, SQL_USER_1, OTP_DIR]) {
        for (const [name, run] of writes) {
          const result = await failure(
            withLogin(world, login, CENTRAL, (c) => withTestActor(c, () => run(c))),
          );
          expect(result.code, `${label}: ${login.user}: ${name}`).toBe('42501');
        }
      }
      expect(await stateOf(id), label).toEqual(before);
    };
    await refused('not locked');
    await asAdmin(LOCK([id, T0, staffId, REASON, T0]));
    await refused('locked');
    const seen = await withLogin(world, APP, CENTRAL, readState(id));
    expect(seen.rows).toEqual([
      {
        staff_locked_at: new Date(T0),
        staff_locked_by: staffId,
        staff_lock_reason: REASON,
        staff_access_ended_at: new Date(T0),
      },
    ]);
    // A SQL user (prb_read) reads no column of the lock.
    const reads: Record<keyof typeof NOT_LOCKED, Run> = {
      staff_locked_at: (c) => c.query('select staff_locked_at from candidate_account'),
      staff_locked_by: (c) => c.query('select staff_locked_by from candidate_account'),
      staff_lock_reason: (c) => c.query('select staff_lock_reason from candidate_account'),
      staff_access_ended_at: (c) => c.query('select staff_access_ended_at from candidate_account'),
    };
    for (const [column, run] of Object.entries(reads)) {
      const read = await failure(withLogin(world, SQL_USER_1, CENTRAL, run));
      expect(read.code, column).toBe('42501');
    }
    await asAdmin(UNLOCK([id, T1]));
    expect(await stateOf(id)).toEqual({ ...NOT_LOCKED, staff_access_ended_at: new Date(T1) });
  });

  it('TC-R1-116-02 prb_app cannot add a locked account, and the registration still works', async () => {
    await seed();
    const account = a2();
    const { id } = account;
    // prb_app has the right on the ID, so the refusal is about the column of the lock.
    const inserts: Record<keyof typeof NOT_LOCKED, Run> = {
      staff_locked_at: (c) =>
        c.query('insert into candidate_account (id, staff_locked_at) values ($1, $2)', [id, T0]),
      staff_locked_by: (c) =>
        c.query('insert into candidate_account (id, staff_locked_by) values ($1, $2)', [
          id,
          staffId,
        ]),
      staff_lock_reason: (c) =>
        c.query('insert into candidate_account (id, staff_lock_reason) values ($1, $2)', [
          id,
          REASON,
        ]),
      staff_access_ended_at: (c) =>
        c.query('insert into candidate_account (id, staff_access_ended_at) values ($1, $2)', [
          id,
          T0,
        ]),
    };
    for (const [column, run] of Object.entries(inserts)) {
      const result = await failure(
        withLogin(world, APP, CENTRAL, (c) => withTestActor(c, () => run(c))),
      );
      expect(result.code, column).toBe('42501');
    }
    expect(await stateOf(account.id)).toBeUndefined();
    await withLogin(world, APP, CENTRAL, (c) => withTestActor(c, () => insertWith(c, account)));
    expect(await stateOf(account.id)).toEqual(NOT_LOCKED);
  });

  it('TC-R1-116-03 the rights on the account are exact for each login (the full lists: TC-R1-117-05)', async () => {
    const columns = await withAdmin(world, CENTRAL, async (c) => {
      const result = await c.query<{ login: string; right: string; names: string[] }>(
        "select l as login, p as right, array_agg(a.attname::text order by a.attnum) filter (where has_column_privilege(l, a.attrelid, a.attnum, p)) as names from unnest(array['prb_app', 'prb_admin', 'prb_read', 'prb_otp_dir']) as l cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) as p cross join pg_attribute a where a.attrelid = 'public.candidate_account'::regclass and a.attnum > 0 and not a.attisdropped group by 1, 2",
      );
      return new Map(result.rows.map((r) => [`${r.login} ${r.right}`, r.names]));
    });
    const account = [
      ...['id', 'registration_no', 'name', 'date_of_birth', 'mobile', 'email', 'password_hash'],
      ...['password_changed_at', 'created_at', 'updated_at'],
    ];
    const lock = Object.keys(NOT_LOCKED);
    const change = ['mobile', 'email', 'password_hash', 'password_changed_at', 'updated_at'];
    // R1-152 (0042): prb_app changes the name and the date of birth, and prb_admin is a member of it.
    const identity = ['name', 'date_of_birth'];
    expect(Object.fromEntries(columns)).toEqual({
      'prb_app SELECT': [...account, ...lock],
      'prb_app INSERT': account,
      'prb_app UPDATE': [...identity, ...change],
      'prb_app REFERENCES': null,
      'prb_admin SELECT': [...account, ...lock],
      'prb_admin INSERT': account,
      'prb_admin UPDATE': [...identity, ...change, ...lock],
      'prb_admin REFERENCES': null,
      'prb_read SELECT': account.filter((name) => name !== 'password_hash'),
      'prb_read INSERT': null,
      'prb_read UPDATE': null,
      'prb_read REFERENCES': null,
      'prb_otp_dir SELECT': null,
      'prb_otp_dir INSERT': null,
      'prb_otp_dir UPDATE': null,
      'prb_otp_dir REFERENCES': null,
    });
  });

  it('TC-R1-116-04 the state is always whole, a second lock is refused, and no error text has the reason', async () => {
    const id = await seed();
    const long = 'x'.repeat(1001);
    const bad: [string, unknown[]][] = [
      ['no reason', [id, T0, staffId, null, T0]],
      ['an empty reason', [id, T0, staffId, '', T0]],
      ['1001 characters', [id, T0, staffId, long, T0]],
      ['no staff ID', [id, T0, null, REASON, T0]],
      ['no time', [id, null, staffId, REASON, T0]],
      ['no end of the access', [id, T0, staffId, REASON, null]],
      ['an end before the lock', [id, T1, staffId, REASON, T0]],
      ['no end in time', [id, T0, staffId, REASON, 'infinity']],
      ['a staff ID with no account', [id, T0, randomUUID(), REASON, T0]],
    ];
    for (const [label, values] of bad) {
      const result = await failure(asAdmin(LOCK(values)));
      expect(['P0001', '23503'], label).toContain(result.code);
      expect(result.text, label).not.toContain(REASON);
      expect(result.text, label).not.toContain(long);
      expect(result.text, label).not.toContain('9876500001');
    }
    // An unlock of an account that is not locked, also only of the time.
    expect((await failure(asAdmin(UNLOCK([id, T1])))).code).toBe('P0001');
    expect(await stateOf(id)).toEqual(NOT_LOCKED);

    await asAdmin(LOCK([id, T0, staffId, REASON, T0]));
    const locked = await stateOf(id);
    const again: [string, Run][] = [
      ['a second lock', LOCK([id, T1, staffId, 'Another text', T1])],
      ['another reason', setReason([id, 'Another text'])],
      ['another end', setEnded([id, T1])],
      // The end of the access never goes back, and never goes away.
      ['an end that goes back', UNLOCK([id, '2026-12-28T06:29:59.999Z'])],
      ['no end', UNLOCK([id, null])],
    ];
    for (const [label, run] of again) {
      const result = await failure(asAdmin(run));
      expect(result.code, label).toBe('P0001');
      expect(result.text).not.toContain(REASON);
    }
    // With no audit context.
    const noContext = await failure(withLogin(world, ADMIN, CENTRAL, UNLOCK([id, T1])));
    expect(noContext.text).toContain('audit_context_missing');
    expect(await stateOf(id)).toEqual(locked);
  });

  it('TC-R1-116-05 the migration keeps the accounts, and none is locked', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, {
      only: readdirSync(new URL('../migrations/central/', import.meta.url))
        .map((file) => file.replace(/\.sql$/, ''))
        .filter((name) => name < MIGRATION),
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });
    const account = a1();
    await withLogin(world, MIGRATOR, CENTRAL, (c) =>
      withTestActor(c, () => insertWith(c, account)),
    );
    const { applied } = await migrateCentral({ url: world.migratorUrl });
    expect(applied).toContain(MIGRATION);
    expect((await migrateCentral({ url: world.migratorUrl })).applied).toEqual([]);
    expect(await stateOf(account.id)).toEqual(NOT_LOCKED);
    await withAdmin(world, CENTRAL, async (c) => {
      const row = await c.query('select password_hash from candidate_account');
      expect(row.rows).toEqual([{ password_hash: account.password_hash }]);
      const problems = await c.query('select table_name, problem from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
    });
  });
});
