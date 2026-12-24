// R1-115 central migration STAFF_DISABLED_MIGRATION: the disable of a staff account ends its open
// contact change requests (rules 1 to 3, 5 and 6 of the brief). The races run with 2 connections: the
// first one stops before its commit, and the test sees in pg_stat_activity that the second one
// waits for a lock. @prb/db cannot use withAudit: the test sets the actor settings itself.
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrateCentral } from '../src/index.js';
import { a1, a2, fakeHash, insertWith, type Account } from './support/accounts.js';
import { setTestActor, withTestActor } from './support/actor.js';
import { withAdmin, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { testFolder } from './support/folders.js';
import {
  ADMIN_PASSWORD,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  startWorld,
  type World,
} from './support/world.js';

const STAFF_DISABLED_MIGRATION = '0035_staff_disabled_requests';
const CENTRAL = 'prb_central';
const APP = { user: 'prb_app', password: APP_PASSWORD };
const ADMIN = { user: 'prb_admin', password: ADMIN_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));

// The shared values of the test-case file.
const T0 = Date.parse('2026-12-28T06:30:00.000Z');
const HOUR = 3_600_000;
const TD = HOUR; // the time of the disable, after T0
const LIFE = 72 * HOUR;
const N1 = '9876511111';
const N3 = '9876533333';
const STEP_MS = 5000; // the limit of 1 race
const ENDED = { state: 'invalid', end_reason: 'staff_disabled' };
const OLD_REASONS = [
  'replaced',
  'value_changed',
  'value_taken',
  'on_hold',
  'linked',
  'notice_failed',
];

type Row = Record<string, unknown>;
type Run = (client: pg.Client) => Promise<unknown>;

let world: World;
let A1: Account;
let A4: Account;
let PA1: string;
let PA2: string;
let SA1: string;
let SA2: string;

const at = (ms: number): string => new Date(T0 + ms).toISOString();
const time = (value: unknown): number => Date.parse(String(value)) - T0;

// The statements of 1 step. Each one runs in an open transaction with an actor.
const openAs =
  (by: string, change: { id?: string; account?: string; replaces?: string; ms?: number } = {}) =>
  (client: pg.Client): Promise<unknown> =>
    client.query(
      "select contact_request_open($1, $2, 'mobile', $3, null, 'madhyamik_admit', 'WB-REF-77812', 'Phone lost, ticket 4411', $4, $5, 10, $6)",
      [
        change.id ?? randomUUID(),
        change.account ?? A1.id,
        N1,
        by,
        change.replaces ?? null,
        at(change.ms ?? 0),
      ],
    );
const setStatus =
  (id: string, status: 'active' | 'disabled', ms = TD) =>
  (client: pg.Client): Promise<unknown> =>
    client.query('update staff_account set status = $2, updated_at = $3 where id = $1', [
      id,
      status,
      at(ms),
    ]);
const disable = (id: string, ms = TD): Run => setStatus(id, 'disabled', ms);
const warned =
  (id: string): Run =>
  (client) =>
    client.query('select contact_request_warned($1, $2)', [id, at(0)]);
const cancel =
  (id: string, by: string): Run =>
  (client) =>
    client.query("select contact_request_end($1, 'cancelled', null, $2, 'Not right', $3)", [
      id,
      by,
      at(TD),
    ]);
const setMobile =
  (value: string): Run =>
  (client) =>
    client.query('update candidate_account set mobile = $2, updated_at = $3 where id = $1', [
      A1.id,
      value,
      at(TD),
    ]);
const complete =
  (id: string): Run =>
  async (client) => {
    await client.query('select contact_request_complete($1, $2)', [id, at(TD)]);
    await setMobile(N1)(client);
  };

// 1 step in 1 transaction of the login.
function as(login: { user: string; password: string }, run: Run): Promise<unknown> {
  return withLogin(world, login, CENTRAL, (client) => withTestActor(client, () => run(client)));
}

// 1 request of the staff member with its warnings. Gives its ID.
async function open(by = PA1, change: { account?: string; ms?: number } = {}): Promise<string> {
  const id = randomUUID();
  await as(ADMIN, openAs(by, { id, ...change }));
  await as(ADMIN, warned(id));
  return id;
}

async function rows(): Promise<Row[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    await client.query("set timezone = 'UTC'");
    const result = await client.query<{ row: Row }>(
      'select to_jsonb(r) as row from contact_request r order by requested_at, id',
    );
    return result.rows.map((r) => r.row);
  });
}

async function rowOf(id: string): Promise<Row> {
  const row = (await rows()).find((r) => r.id === id);
  if (row === undefined) throw new Error('no request row');
  return row;
}

// The column `value` of the first row, read by the superuser.
async function valueOf(
  read: (client: pg.Client) => Promise<{ rows: { value: unknown }[] }>,
): Promise<unknown> {
  return (await withAdmin(world, CENTRAL, read)).rows[0]?.value;
}

const changeRows = (): Promise<unknown> =>
  valueOf((c) =>
    c.query("select count(*)::int as value from audit_change where table_name = 'contact_request'"),
  );
const statusOf = (id: string): Promise<unknown> =>
  valueOf((c) => c.query('select status as value from staff_account where id = $1', [id]));
const mobileOf = (id: string): Promise<unknown> =>
  valueOf((c) => c.query('select mobile as value from candidate_account where id = $1', [id]));

async function insertStaff(client: pg.Client, name: string, role: string): Promise<string> {
  const id = randomUUID();
  await client.query(
    "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', $3, 'active', $4, false, now(), now())",
    [id, `${name}@prb.example.test`, role, fakeHash()],
  );
  return id;
}

async function seed(): Promise<void> {
  A1 = a1();
  A4 = a2();
  await as(MIGRATOR, async (client) => {
    await insertWith(client, A1);
    await insertWith(client, A4);
    PA1 = await insertStaff(client, 'pa1', 'prb_admin');
    PA2 = await insertStaff(client, 'pa2', 'prb_admin');
    SA1 = await insertStaff(client, 'sa1', 'super_admin');
    SA2 = await insertStaff(client, 'sa2', 'super_admin');
  });
}

// 1 row of contact_request as the owner writes it, with changes.
function insertRow(change: Row): Promise<unknown> {
  const row: Row = {
    id: randomUUID(),
    account_id: A1.id,
    lost: 'mobile',
    old_mobile: A1.mobile,
    old_email: A1.email,
    new_mobile: N1,
    proof_kind: 'madhyamik_admit',
    proof_reference: 'WB-REF-77812',
    reason: 'Phone lost, ticket 4411',
    state: 'waiting',
    requested_by: PA1,
    requested_at: at(0),
    expires_at: at(LIFE),
    ...change,
  };
  return as(MIGRATOR, (client) =>
    client.query(
      'insert into contact_request select * from jsonb_populate_record(null::contact_request, $1::jsonb)',
      [JSON.stringify(row)],
    ),
  );
}

// 1 request in each end state, and as invalid with each reason of 0031.
async function insertEnded(): Promise<void> {
  const ended = { ended_at: at(1) };
  await insertRow({ ...ended, state: 'completed' });
  await insertRow({ ...ended, state: 'cancelled', ended_by: SA1, end_text: 'Not right' });
  await insertRow({ ...ended, state: 'refused' });
  await insertRow({ state: 'expired', ended_at: at(LIFE) });
  for (const end_reason of OLD_REASONS) await insertRow({ ...ended, state: 'invalid', end_reason });
}

async function waitsForLock(pid: number): Promise<void> {
  const end = Date.now() + STEP_MS;
  while (Date.now() < end) {
    const type = await valueOf((c) =>
      c.query('select wait_event_type as value from pg_stat_activity where pid = $1', [pid]),
    );
    if (type === 'Lock') return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the second connection did not wait');
}

// Connection 1 runs `first` and stops before its end. Connection 2 runs `second` and must wait.
// Then connection 1 ends. Gives the error message of connection 2, or 'ok'. A deadlock gives its
// own message (no expected value), and lock_timeout is the limit of the wait.
async function race(
  first: Run,
  second: Run,
  end: 'commit' | 'rollback' = 'commit',
): Promise<string> {
  return withLogin(world, ADMIN, CENTRAL, (one) =>
    withLogin(world, ADMIN, CENTRAL, async (two) => {
      for (const client of [one, two]) {
        await client.query("select set_config('lock_timeout', $1, false)", [String(STEP_MS)]);
        await client.query('begin');
        await setTestActor(client);
      }
      const pid = await two.query<{ pid: number }>('select pg_backend_pid() as pid');
      await first(one);
      const other = second(two).then(
        async () => {
          await two.query('commit');
          return 'ok';
        },
        async (error: unknown) => {
          await two.query('rollback');
          return (error as Error).message;
        },
      );
      await waitsForLock(pid.rows[0]?.pid ?? 0);
      await (end === 'commit' ? one.query('commit') : one.query('rollback'));
      return other;
    }),
  );
}

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

describe('R1-115 the disable of a staff account ends its open requests', () => {
  beforeEach(async () => {
    await world.stateC();
    await seed();
  });

  it('TC-R1-115-02 a request that ended by time before the disable becomes expired', async () => {
    for (const [ms, state, end_reason, ended] of [
      [LIFE - 1, 'invalid', 'staff_disabled', LIFE - 1],
      [LIFE, 'expired', null, LIFE],
      [300_000_000, 'expired', null, LIFE],
    ] as const) {
      const id = randomUUID();
      await as(ADMIN, openAs(PA1, { id }));
      await as(ADMIN, disable(PA1, ms));
      const row = await rowOf(id);
      expect(row, String(ms)).toMatchObject({ state, end_reason });
      expect(time(row.ended_at), String(ms)).toBe(ended);
      await as(ADMIN, setStatus(PA1, 'active'));
    }
  });

  it('TC-R1-115-03 a request that ended before does not change', async () => {
    await insertEnded();
    const before = await rows();
    expect(before).toHaveLength(4 + OLD_REASONS.length);
    const changes = await changeRows();
    await as(ADMIN, disable(PA1));
    expect(await statusOf(PA1)).toBe('disabled');
    expect(await rows()).toEqual(before);
    expect(await changeRows()).toBe(changes);
  });

  it('TC-R1-115-06 another change of the staff row ends no request', async () => {
    const id = await open();
    const before = await rowOf(id);
    const changes = await changeRows();
    const steps: Run[] = [
      (c) => c.query("update staff_account set role = 'prb_user' where id = $1", [PA1]),
      (c) =>
        c.query('update staff_account set password_hash = $2 where id = $1', [PA1, fakeHash()]),
      (c) => c.query("update staff_account set totp_secret_enc = 'v1:x' where id = $1", [PA1]),
      setStatus(PA1, 'active'),
    ];
    for (const step of steps) await as(ADMIN, step);
    expect(await rowOf(id)).toEqual(before);
    expect(await changeRows()).toBe(changes);
    // The disable of the same account ends it.
    await as(ADMIN, disable(PA1));
    expect(await rowOf(id)).toMatchObject(ENDED);
  });
});

describe('R1-115 the races of the disable', () => {
  beforeEach(async () => {
    await world.stateC();
    await seed();
  });

  it('TC-R1-115-07 an open that is not committed makes the disable wait, and then ends', async () => {
    const id = randomUUID();
    expect(await race(openAs(PA1, { id, ms: TD + 1 }), disable(PA1))).toBe('ok');
    const row = await rowOf(id);
    expect(row).toMatchObject(ENDED);
    // The end is never before the create.
    expect(time(row.ended_at)).toBe(TD + 1);
    expect(await statusOf(PA1)).toBe('disabled');
  });

  it('TC-R1-115-08 a disable that is not committed makes the open wait, and the open is refused', async () => {
    const id = randomUUID();
    expect(await race(disable(PA1), openAs(PA1, { id }), 'rollback')).toBe('ok');
    expect((await rowOf(id)).state).toBe('waiting');
    expect(await race(disable(PA1), openAs(PA1, { account: A4.id }))).toBe(
      'contact_request_staff_not_found',
    );
    expect(await rows()).toHaveLength(1);
    expect(await rowOf(id)).toMatchObject(ENDED);
  });

  it('TC-R1-115-09 a complete that is first stays completed', async () => {
    const id = await open();
    expect(await race(complete(id), disable(PA1))).toBe('ok');
    expect(await rowOf(id)).toMatchObject({ state: 'completed', end_reason: null });
    expect(await mobileOf(A1.id)).toBe(N1);
    expect(await statusOf(PA1)).toBe('disabled');
  });

  it('TC-R1-115-10 (db) a disable that is first refuses the complete', async () => {
    const id = await open();
    expect(await race(disable(PA1), complete(id))).toBe('contact_request_not_open');
    expect(await rowOf(id)).toMatchObject(ENDED);
    expect(await mobileOf(A1.id)).toBe(A1.mobile);
  });

  it('TC-R1-115-11 a replace and a disable, in the 2 orders', async () => {
    // (a) PA2 replaces the request of PA1.
    let old = await open();
    let made = randomUUID();
    const replace = (by: string) => openAs(by, { id: made, replaces: old, ms: TD });
    expect(await race(replace(PA2), disable(PA1))).toBe('ok');
    expect(await rowOf(old)).toMatchObject({ state: 'invalid', end_reason: 'replaced' });
    expect(await rowOf(made)).toMatchObject({ state: 'waiting', requested_by: PA2 });
    await as(ADMIN, cancel(made, SA1));

    await as(ADMIN, setStatus(PA1, 'active'));
    old = await open();
    made = randomUUID();
    expect(await race(disable(PA1), replace(PA2))).toBe('contact_request_not_open');
    expect(await rowOf(old)).toMatchObject(ENDED);

    // (b) PA1 replaces its own request.
    await as(ADMIN, setStatus(PA1, 'active'));
    old = await open();
    made = randomUUID();
    expect(await race(replace(PA1), disable(PA1))).toBe('ok');
    expect(await rowOf(old)).toMatchObject({ state: 'invalid', end_reason: 'replaced' });
    expect(await rowOf(made)).toMatchObject(ENDED);

    await as(ADMIN, setStatus(PA1, 'active'));
    old = await open();
    made = randomUUID();
    expect(await race(disable(PA1), replace(PA1))).toBe('contact_request_staff_not_found');
    expect(await rowOf(old)).toMatchObject(ENDED);
  });

  it('TC-R1-115-12 a cancel and a disable, in the 2 orders, also of the own request', async () => {
    // (a) the request of PA1, (b) the request of the super admin who cancels.
    for (const owner of [PA1, SA1]) {
      const first = await open(owner);
      expect(await race(cancel(first, SA1), disable(owner)), owner).toBe('ok');
      expect(await rowOf(first)).toMatchObject({ state: 'cancelled', ended_by: SA1 });
      await as(ADMIN, setStatus(owner, 'active'));

      const second = await open(owner);
      expect(await race(disable(owner), cancel(second, SA1)), owner).toBe(
        'contact_request_not_open',
      );
      expect(await rowOf(second)).toMatchObject(ENDED);
      await as(ADMIN, setStatus(owner, 'active'));
    }
    expect(await statusOf(SA2)).toBe('active');
  });

  it('TC-R1-115-13 a change of the contact value and a disable, in the 2 orders', async () => {
    const first = await open();
    expect(await race(setMobile(N3), disable(PA1))).toBe('ok');
    expect(await rowOf(first)).toMatchObject({ state: 'invalid', end_reason: 'value_changed' });
    expect(await mobileOf(A1.id)).toBe(N3);

    await as(ADMIN, setStatus(PA1, 'active'));
    await as(ADMIN, setMobile(A1.mobile));
    const second = await open();
    expect(await race(disable(PA1), setMobile(N3))).toBe('ok');
    expect(await rowOf(second)).toMatchObject(ENDED);
    expect(await mobileOf(A1.id)).toBe(N3);
  });
});

describe('R1-115 the rights and the migration', () => {
  it('TC-R1-115-20 no login gets a new right, and only the disable gives the reason', async () => {
    await world.stateC();
    await seed();
    const id = await open();
    for (const login of [APP, ADMIN]) {
      const bad = await rejection(
        as(login, (c) =>
          c.query("select contact_request_end($1, 'invalid', 'staff_disabled', null, null, $2)", [
            id,
            at(1),
          ]),
        ),
      );
      expect((bad as Error).message, login.user).toBe('contact_request_bad_input');
      const writes: Run[] = [
        (c) => c.query('insert into contact_request select * from contact_request'),
        (c) => c.query("update contact_request set state = 'completed'"),
        (c) => c.query('delete from contact_request'),
      ];
      for (const write of writes) {
        expect(await sqlState(as(login, write)), login.user).toBe('42501');
      }
    }
    expect((await rowOf(id)).state).toBe('waiting');

    await withAdmin(world, CENTRAL, async (client) => {
      const functions = await client.query<{
        name: string;
        definer: boolean;
        config: string[];
        source: string;
        granted: string[];
      }>(
        "select p.proname::text as name, p.prosecdef as definer, p.proconfig as config, p.prosrc as source, array(select r.role from (values ('public'), ('prb_app'), ('prb_admin'), ('prb_read'), ('prb_otp_dir')) as r(role) where has_function_privilege(r.role, p.oid, 'execute')) as granted from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('contact_request_open', 'contact_request_staff_disabled') order by 1",
      );
      expect(functions.rows.map((f) => [f.name, f.granted])).toEqual([
        // prb_admin is a member of prb_app, as before.
        ['contact_request_open', ['prb_app', 'prb_admin']],
        ['contact_request_staff_disabled', []],
      ]);
      for (const f of functions.rows) {
        expect(f.definer, f.name).toBe(true);
        expect(f.config, f.name).toEqual(['search_path=public, pg_temp', 'TimeZone=UTC']);
        expect(f.source.toLowerCase(), f.name).not.toMatch(/\bexecute\b|format\(/);
      }
      const writes = await client.query(
        "select r.role, p.privilege from (values ('prb_app'), ('prb_admin'), ('prb_read'), ('prb_otp_dir')) as r(role), (values ('insert'), ('update'), ('delete')) as p(privilege) where has_table_privilege(r.role, 'contact_request', p.privilege)",
      );
      expect(writes.rows).toEqual([]);
    });
  });

  it('TC-R1-115-21 the migration changes no row, and the check has the new reason', async () => {
    await world.stateR();
    const before = (await readdir(CENTRAL_DIR))
      .filter((file) => file.endsWith('.sql'))
      .map((file) => file.slice(0, -'.sql'.length))
      .filter((name) => name < STAFF_DISABLED_MIGRATION);
    const dir = await testFolder('central', {}, undefined, { only: before });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: dir });
    await seed();
    await insertEnded();
    // The account is disabled before the migration: its request stays (runbook of the README).
    await insertRow({ requested_by: PA2 });
    await as(ADMIN, disable(PA2));
    const old = await rows();
    expect(old).toHaveLength(5 + OLD_REASONS.length);

    expect((await migrateCentral({ url: world.migratorUrl })).applied).toContain(
      STAFF_DISABLED_MIGRATION,
    );
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
    expect(await rows()).toEqual(old);
    await withAdmin(world, CENTRAL, async (client) => {
      expect((await client.query('select * from audit_trigger_problems()')).rows).toEqual([]);
    });

    const ended = { ended_at: at(1), account_id: A4.id };
    await insertRow({ ...ended, state: 'invalid', end_reason: 'staff_disabled' });
    for (const change of [
      { state: 'cancelled', end_reason: 'staff_disabled', ended_by: SA1, end_text: 'Not right' },
      { state: 'invalid', end_reason: 'other' },
    ]) {
      const error = (await rejection(insertRow({ ...ended, ...change }))) as pg.DatabaseError;
      expect([error.code, error.constraint]).toEqual(['23514', 'contact_request_end_reason_check']);
    }

    // The functions of 0031 work as before.
    const waiting = (await rows()).find((row) => row.state === 'waiting');
    await as(ADMIN, cancel(String(waiting?.id), SA1));
    // SA1: PA1 has more than 10 requests of this day.
    await as(ADMIN, complete(await open(SA1)));
    expect((await rows()).filter((row) => row.state === 'completed')).toHaveLength(2);
  });
});
