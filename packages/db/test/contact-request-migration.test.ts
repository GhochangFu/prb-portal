// R1-105 central migration CONTACT_REQUEST_MIGRATION: the table contact_request, its rights, its
// 4 state functions, the trigger on candidate_account and the redaction list (TC-R1-105-70,
// TC-R1-105-71, TC-R1-105-72). The database is the last guard of the 24-hour wait. @prb/db cannot
// use withAudit (plan change P2 of R1-06): "in withAudit" is the test actor here (only the audit
// context matters). The part of TC-R1-105-72 with the API is in apps/api/test.
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditRecordChangeSource,
  auditTriggerProblems,
  CONTACT_REQUEST_MIGRATION,
  REDACTION_LISTS,
} from '../src/audit-triggers.js';
import { migrateCentral } from '../src/index.js';
import { a1, a2, fakeHash, insertWith, type Account } from './support/accounts.js';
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
const APP = { user: 'prb_app', password: APP_PASSWORD };
const ADMIN = { user: 'prb_admin', password: ADMIN_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const OTP_DIR = { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD };
const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));

// The shared values of the test-case file.
const T0 = Date.parse('2026-12-28T06:30:00.000Z');
const HOUR = 3_600_000;
const N1 = '9876511111';
const E1 = 'new.a1@example.test';
const PROOF = 'WB-REF-77812';
const REASON = 'Phone lost, ticket 4411';
const FUNCTIONS = [
  'contact_request_account_changed',
  'contact_request_complete',
  'contact_request_end',
  'contact_request_open',
  'contact_request_staff_disabled', // R1-115 (0035)
  'contact_request_warned',
];

let world: World;
let A1: Account;
let A2: Account;
let PA1: string;
let PA2: string;
let OFF: string; // a disabled staff member

function at(ms: number): string {
  return new Date(T0 + ms).toISOString();
}

type Row = Record<string, unknown>;
type Run = (client: pg.Client) => Promise<unknown>;

interface OpenInput {
  id: string | null;
  account: string | null;
  lost: string | null;
  mobile: string | null;
  email: string | null;
  proofKind: string | null;
  proof: string | null;
  reason: string | null;
  by: string | null;
  replaces: string | null;
  limit: number | null;
  now: string | null;
}

// 1 statement (or more) in 1 transaction with the test actor.
function asLogin<T>(
  login: { user: string; password: string },
  run: (client: pg.Client) => Promise<T>,
): Promise<T> {
  return withLogin(world, login, CENTRAL, (client) => withTestActor(client, () => run(client)));
}

function asApp<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  return asLogin(APP, run);
}

function asOwner<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  return asLogin(MIGRATOR, run);
}

function openWith(client: pg.Client, change: Partial<OpenInput> = {}): Promise<unknown> {
  const i: OpenInput = {
    id: randomUUID(),
    account: A1.id,
    lost: 'both',
    mobile: N1,
    email: E1,
    proofKind: 'madhyamik_admit',
    proof: PROOF,
    reason: REASON,
    by: PA1,
    replaces: null,
    limit: 10,
    now: at(0),
    ...change,
  };
  return client.query(
    'select contact_request_open($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)',
    [
      i.id,
      i.account,
      i.lost,
      i.mobile,
      i.email,
      i.proofKind,
      i.proof,
      i.reason,
      i.by,
      i.replaces,
      i.limit,
      i.now,
    ],
  );
}

const MOBILE_ONLY = { lost: 'mobile', email: null };
const EMAIL_ONLY = { lost: 'email', mobile: null };

async function open(change: Partial<OpenInput> = {}): Promise<string> {
  const id = randomUUID();
  await asApp((client) => openWith(client, { id, ...change }));
  return id;
}

function warned(id: string | null, now: string | null): Promise<unknown> {
  return asApp((client) => client.query('select contact_request_warned($1, $2)', [id, now]));
}

function complete(id: string | null, now: string | null): Promise<unknown> {
  return asApp((client) => client.query('select contact_request_complete($1, $2)', [id, now]));
}

function end(
  id: string | null,
  state: string | null,
  now: string | null,
  more: { endReason?: string; by?: string | null; text?: string | null } = {},
): Promise<unknown> {
  return asApp((client) =>
    client.query('select contact_request_end($1, $2, $3, $4, $5, $6)', [
      id,
      state,
      more.endReason ?? null,
      more.by ?? null,
      more.text ?? null,
      now,
    ]),
  );
}

// All rows as JSON text of PostgreSQL (UTC), read as the superuser.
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

async function auditCount(): Promise<number> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ n: number }>('select count(*)::int as n from audit_change');
    return result.rows[0]?.n ?? -1;
  });
}

function time(value: unknown): number {
  return Date.parse(String(value)) - T0;
}

function secrets(): string[] {
  return [A1.mobile, A1.email, A2.mobile, A2.email, N1, E1, PROOF, REASON];
}

// The call fails with SQLSTATE `code` (and the message), no field of the error has a value of the
// row, and the call changes nothing (the table and the change log are equal).
async function refused(
  call: () => Promise<unknown>,
  message: string | null,
  code = 'P0001',
): Promise<void> {
  const before = { rows: await rows(), audit: await auditCount() };
  const error = await rejection(call());
  expect(error).toBeInstanceOf(pg.DatabaseError);
  const failure = error as pg.DatabaseError;
  if (message !== null) expect(failure.message).toBe(message);
  expect(failure.code, message ?? failure.message).toBe(code);
  const text = `${failure.message} ${JSON.stringify(failure)}`;
  for (const secret of secrets()) expect(text).not.toContain(secret);
  expect({ rows: await rows(), audit: await auditCount() }).toEqual(before);
}

async function insertStaff(client: pg.Client, email: string, status = 'active'): Promise<string> {
  const id = randomUUID();
  await client.query(
    "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', 'prb_admin', $3, $4, false, now(), now())",
    [id, email, status, fakeHash()],
  );
  return id;
}

async function seed(): Promise<void> {
  A1 = a1();
  A2 = a2();
  await asOwner(async (client) => {
    await insertWith(client, A1);
    await insertWith(client, A2);
    PA1 = await insertStaff(client, 'pa1@prb.example.test');
    PA2 = await insertStaff(client, 'pa2@prb.example.test');
    OFF = await insertStaff(client, 'off@prb.example.test', 'disabled');
  });
}

// The self-service change of 1 contact value of A1.
function setContact(
  client: pg.Client,
  column: 'mobile' | 'email',
  value: string,
  updatedAt: string,
): Promise<unknown> {
  const values = [A1.id, value, updatedAt];
  return column === 'mobile'
    ? client.query(
        'update candidate_account set mobile = $2, updated_at = $3 where id = $1',
        values,
      )
    : client.query(
        'update candidate_account set email = $2, updated_at = $3 where id = $1',
        values,
      );
}

// The row of the request RB as the owner writes it, with changes.
function insertAsOwner(change: Row = {}): Promise<unknown> {
  const row: Row = {
    id: randomUUID(),
    account_id: A2.id,
    lost: 'both',
    old_mobile: A2.mobile,
    old_email: A2.email,
    new_mobile: N1,
    new_email: E1,
    proof_kind: 'madhyamik_admit',
    proof_reference: PROOF,
    reason: REASON,
    state: 'waiting',
    end_reason: null,
    requested_by: PA1,
    requested_at: at(0),
    warned_at: null,
    completable_from: null,
    expires_at: at(72 * HOUR),
    ended_at: null,
    ended_by: null,
    end_text: null,
    ...change,
  };
  return asOwner((client) =>
    client.query(
      'insert into contact_request select * from jsonb_populate_record(null::contact_request, $1::jsonb)',
      [JSON.stringify(row)],
    ),
  );
}

async function constraintOf(promise: Promise<unknown>): Promise<[unknown, unknown]> {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(pg.DatabaseError);
  const failure = error as pg.DatabaseError;
  return [failure.code, failure.constraint];
}

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

describe('R1-105 the rights of contact_request', () => {
  beforeEach(async () => {
    await world.stateC();
    await seed();
  });

  it('TC-R1-105-70 prb_app changes the table only through the functions, in an audit context', async () => {
    const id = await open();
    const writes: Run[] = [
      (c) => c.query('insert into contact_request select * from contact_request'),
      (c) => c.query("update contact_request set state = 'completed'"),
      (c) => c.query('update contact_request set completable_from = requested_at'),
      (c) => c.query('delete from contact_request'),
      (c) => c.query('truncate contact_request'),
    ];
    for (const write of writes) await refused(() => asApp(write), null, '42501');
    const seen = await asApp((client) =>
      client.query<{ old_mobile: string }>('select old_mobile from contact_request'),
    );
    expect(seen.rows).toEqual([{ old_mobile: A1.mobile }]);

    // Each function outside the audit context, on a row where it works inside the context.
    const noContext = (run: Run): Promise<void> =>
      refused(() => withLogin(world, APP, CENTRAL, run), 'audit_context_missing', '42501');
    await noContext((c) => openWith(c, { account: A2.id }));
    await noContext((c) => c.query('select contact_request_warned($1, $2)', [id, at(0)]));
    await warned(id, at(0));
    await noContext((c) => c.query('select contact_request_complete($1, $2)', [id, at(24 * HOUR)]));
    await noContext((c) =>
      c.query("select contact_request_end($1, 'refused', null, null, null, $2)", [id, at(HOUR)]),
    );
    await complete(id, at(24 * HOUR));
    const other = await open({ account: A2.id });
    await end(other, 'refused', at(HOUR));
    expect((await rowOf(id)).state).toBe('completed');
    expect((await rowOf(other)).state).toBe('refused');
  });

  it('TC-R1-105-70 prb_read and prb_otp_dir cannot read a contact value or call a function', async () => {
    const id = await open();
    await withAdmin(world, 'postgres', async (admin) => {
      const found = await admin.query("select 1 from pg_roles where rolname = 'sql_user_1'");
      if (found.rows.length === 0) await createLogin(admin, SQL_USER_1, 'prb_read');
      await admin.query('grant connect on database prb_central to sql_user_1');
    });
    const runs: Run[] = [
      (c) => c.query('select old_mobile from contact_request'),
      (c) => c.query('select old_email from contact_request'),
      (c) => c.query('select new_mobile from contact_request'),
      (c) => c.query('select new_email from contact_request'),
      (c) => c.query('select proof_reference from contact_request'),
      (c) => c.query('select reason from contact_request'),
      (c) => c.query('select end_text from contact_request'),
      (c) => c.query("update contact_request set state = 'completed'"),
      (c) => c.query('delete from contact_request'),
      (c) => openWith(c),
      (c) => c.query('select contact_request_warned($1, $2)', [id, at(0)]),
      (c) => c.query('select contact_request_complete($1, $2)', [id, at(0)]),
      (c) =>
        c.query("select contact_request_end($1, 'refused', null, null, null, $2)", [id, at(0)]),
    ];
    for (const login of [SQL_USER_1, OTP_DIR]) {
      for (const run of runs) await refused(() => asLogin(login, run), null, '42501');
    }
    const seen = await asLogin(SQL_USER_1, (client) =>
      client.query(
        'select id::text as id, account_id, lost, proof_kind, state, end_reason, requested_by, requested_at, warned_at, completable_from, expires_at, ended_at, ended_by from contact_request',
      ),
    );
    expect(seen.rows).toMatchObject([{ id, state: 'waiting' }]);
    await refused(
      () => asLogin(OTP_DIR, (client) => client.query('select id from contact_request')),
      null,
      '42501',
    );
  });

  it('TC-R1-105-70 public has no right, and each function has a fixed search_path and no dynamic SQL', async () => {
    await withAdmin(world, CENTRAL, async (client) => {
      const table = await client.query<{ role: string; rights: string[] }>(
        "select r.role, array(select p.name from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) as p(name) where has_table_privilege(r.role, 'public.contact_request', p.name)) as rights from (values ('public'), ('prb_app'), ('prb_read'), ('prb_otp_dir')) as r(role)",
      );
      expect(table.rows).toEqual([
        { role: 'public', rights: [] },
        { role: 'prb_app', rights: ['select'] },
        { role: 'prb_read', rights: [] },
        { role: 'prb_otp_dir', rights: [] },
      ]);
      const functions = await client.query<{
        name: string;
        definer: boolean;
        config: string[];
        source: string;
        granted: string[];
      }>(
        "select p.proname::text as name, p.prosecdef as definer, p.proconfig as config, p.prosrc as source, array(select r.role from (values ('public'), ('prb_app'), ('prb_read'), ('prb_otp_dir')) as r(role) where has_function_privilege(r.role, p.oid, 'execute')) as granted from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'contact\\_request\\_%' order by p.proname collate \"C\"",
      );
      expect(functions.rows.map((f) => f.name)).toEqual(FUNCTIONS);
      for (const f of functions.rows) {
        expect(f.definer, f.name).toBe(true);
        expect(f.config, f.name).toEqual(['search_path=public, pg_temp', 'TimeZone=UTC']);
        expect(f.source.toLowerCase(), f.name).not.toMatch(/\bexecute\b/);
        expect(f.source.toLowerCase(), f.name).not.toMatch(/\bformat\s*\(/);
        // A trigger function has no grant: a login that has it could put it on its own table.
        const trigger = ['contact_request_account_changed', 'contact_request_staff_disabled'];
        expect(f.granted, f.name).toEqual(trigger.includes(f.name) ? [] : ['prb_app']);
      }
    });
  });

  it('TC-R1-105-70 (index) the requests of 1 account have an index in the order of the list', async () => {
    const defs = await asOwner(
      async (client) =>
        (
          await client.query<{ indexdef: string }>(
            "select indexdef from pg_indexes where tablename = 'contact_request'",
          )
        ).rows,
    );
    expect(
      defs.filter(({ indexdef }) => indexdef.endsWith('(account_id, requested_at DESC, id)')),
    ).toHaveLength(1);
  });
});

describe('R1-105 the state functions of contact_request', () => {
  beforeEach(async () => {
    await world.stateC();
    await seed();
  });

  it('TC-R1-105-71 open writes the old values of the account and 72 hours, and permits 1 open request', async () => {
    const id = await open();
    const row = await rowOf(id);
    expect(row).toMatchObject({
      account_id: A1.id,
      lost: 'both',
      old_mobile: A1.mobile,
      old_email: A1.email,
      new_mobile: N1,
      new_email: E1,
      proof_kind: 'madhyamik_admit',
      proof_reference: PROOF,
      reason: REASON,
      state: 'waiting',
      end_reason: null,
      requested_by: PA1,
      warned_at: null,
      completable_from: null,
      ended_at: null,
      ended_by: null,
      end_text: null,
    });
    expect([time(row.requested_at), time(row.expires_at)]).toEqual([0, 72 * HOUR]);

    await refused(() => open({ now: at(HOUR) }), 'contact_request_open');
    await refused(() => open({ replaces: randomUUID() }), 'contact_request_open');
    // As the owner: the unique index, and the wait of 24 hours.
    expect(await constraintOf(insertAsOwner({ account_id: A1.id }))).toEqual([
      '23505',
      'contact_request_waiting_key',
    ]);
    expect(
      await constraintOf(
        asOwner((client) =>
          client.query(
            'update contact_request set warned_at = requested_at, completable_from = requested_at',
          ),
        ),
      ),
    ).toEqual(['23514', 'contact_request_wait_check']);
    expect(
      await constraintOf(
        asOwner((client) =>
          client.query('update contact_request set completable_from = requested_at'),
        ),
      ),
    ).toEqual(['23514', 'contact_request_wait_check']);
  });

  it('TC-R1-105-71 open refuses each bad input with a fixed name, also a null', async () => {
    const bad = (change: Partial<OpenInput>, name = 'contact_request_bad_input') =>
      refused(() => open(change), name);
    for (const limit of [0, 101, -1, null]) await bad({ limit });
    for (const now of [null, 'infinity', '-infinity']) await bad({ now });
    await bad({ id: null });
    for (const lost of [null, 'phone', '']) await bad({ lost });
    // The new values must fit the lost values.
    await bad({ mobile: null });
    await bad({ email: null });
    await bad({ mobile: null, email: null });
    await bad({ lost: 'mobile' });
    await bad({ lost: 'email' });
    await bad({ ...MOBILE_ONLY, mobile: null });
    await bad({ ...EMAIL_ONLY, email: null });
    await bad({ mobile: '1234567890' });
    await bad({ mobile: `${N1}\n` });
    await bad({ email: 'x@' });
    await bad({ email: `${'x'.repeat(250)}@a.in` });
    for (const proofKind of [null, '', 'Bad Kind']) await bad({ proofKind });
    for (const proof of [null, '', 'x'.repeat(101)]) await bad({ proof });
    for (const reason of [null, '', 'x'.repeat(1001)]) await bad({ reason });
    // A new value that is the stored value.
    await bad({ mobile: A1.mobile });
    await bad({ email: A1.email });
    // The people.
    for (const by of [null, randomUUID(), OFF])
      await bad({ by }, 'contact_request_staff_not_found');
    for (const account of [null, randomUUID()]) {
      await bad({ account }, 'contact_request_candidate_not_found');
    }
    await bad({ replaces: randomUUID() }, 'contact_request_not_open');
    expect(await rows()).toEqual([]);

    // The lost mobile number needs an e-mail address for the warning.
    await asOwner((client) =>
      client.query("update candidate_account set email = '' where id = $1", [A2.id]),
    );
    await bad({ ...MOBILE_ONLY, account: A2.id }, 'contact_request_email_required');
    await open({ ...EMAIL_ONLY, account: A2.id });
  });

  it('TC-R1-105-71 open replaces the open request only on purpose, and ends an old one by time', async () => {
    const first = await open();
    const second = await open({ replaces: first, by: PA2, now: at(HOUR) });
    const replaced = await rowOf(first);
    expect(replaced).toMatchObject({ state: 'invalid', end_reason: 'replaced', ended_by: PA2 });
    expect(time(replaced.ended_at)).toBe(HOUR);
    expect((await rowOf(second)).state).toBe('waiting');
    await refused(() => open({ replaces: first, now: at(2 * HOUR) }), 'contact_request_open');

    await refused(() => open({ now: at(73 * HOUR - 1) }), 'contact_request_open');
    const third = await open({ now: at(80 * HOUR) });
    // It ended at its own end time, not at the time of the new request.
    const old = await rowOf(second);
    expect(old).toMatchObject({ state: 'expired', end_reason: null, ended_by: null });
    expect(time(old.ended_at)).toBe(73 * HOUR);
    expect((await rowOf(third)).state).toBe('waiting');
  });

  it('TC-R1-105-71 the daily limit counts the IST day of the staff member, without notice_failed', async () => {
    // 28 December IST ends at 18:30 UTC: T0 + 12 h.
    const first = await open({ limit: 2 });
    await end(first, 'invalid', at(1), { endReason: 'notice_failed' });
    const second = await open({ limit: 2, now: at(2) });
    await end(second, 'refused', at(3));
    await open({ limit: 2, now: at(4) });
    await refused(
      () => open({ limit: 2, account: A2.id, now: at(12 * HOUR - 1) }),
      'contact_request_daily_limit',
    );
    // Another staff member has an own count, and the next IST day starts at 0.
    const other = await open({ limit: 1, account: A2.id, by: PA2, now: at(5) });
    await end(other, 'refused', at(6));
    await open({ limit: 1, account: A2.id, now: at(12 * HOUR) });
  });

  it('TC-R1-105-71 2 creates of 1 staff member at the same time cannot pass the daily limit', async () => {
    await withLogin(world, APP, CENTRAL, async (holder) => {
      const { second } = await withTestActor(holder, async () => {
        await openWith(holder, { limit: 1 });
        const waiting = open({ limit: 1, account: A2.id }).then(
          () => 'made',
          (error: unknown) => (error instanceof Error ? error.message : 'unknown'),
        );
        // The second call waits for the lock of the staff member.
        await expect
          .poll(
            () =>
              withAdmin(world, CENTRAL, async (client) => {
                const waits = await client.query<{ n: number }>(
                  "select count(*)::int as n from pg_locks where locktype = 'advisory' and classid = 7270 and not granted",
                );
                return waits.rows[0]?.n;
              }),
            { timeout: 10_000 },
          )
          .toBe(1);
        return { second: waiting };
      });
      expect(await second).toBe('contact_request_daily_limit');
    });
    expect(await rows()).toHaveLength(1);
  });

  it('TC-R1-105-71 warned starts the wait: 24 hours for both, none for 1 value', async () => {
    const both = await open();
    const one = await open({ ...MOBILE_ONLY, account: A2.id });
    await refused(() => warned(both, null), 'contact_request_bad_input');
    await refused(() => warned(null, at(0)), 'contact_request_not_open');
    await refused(() => warned(randomUUID(), at(0)), 'contact_request_not_open');
    await refused(() => warned(both, at(72 * HOUR)), 'contact_request_not_open');
    await warned(both, at(1000));
    await warned(one, at(1000));
    const waits = await rowOf(both);
    expect([time(waits.warned_at), time(waits.completable_from)]).toEqual([1000, 24 * HOUR + 1000]);
    const free = await rowOf(one);
    expect([time(free.warned_at), time(free.completable_from)]).toEqual([1000, 1000]);
    // A second call cannot move the time.
    await refused(() => warned(both, at(2000)), 'contact_request_not_open');
    await complete(one, at(1000));
    await refused(() => warned(one, at(2000)), 'contact_request_not_open');
  });

  it('TC-R1-105-71 complete works only from completable_from to expires_at', async () => {
    const id = await open();
    await refused(() => complete(id, at(24 * HOUR)), 'contact_request_not_warned');
    await warned(id, at(0));
    await refused(() => complete(id, null), 'contact_request_bad_input');
    await refused(() => complete(null, at(24 * HOUR)), 'contact_request_not_open');
    await refused(() => complete(randomUUID(), at(24 * HOUR)), 'contact_request_not_open');
    await refused(() => complete(id, at(0)), 'contact_request_too_early');
    await refused(() => complete(id, at(24 * HOUR - 1)), 'contact_request_too_early');
    await refused(() => complete(id, at(72 * HOUR)), 'contact_request_expired');
    await complete(id, at(24 * HOUR));
    const row = await rowOf(id);
    expect(row).toMatchObject({ state: 'completed', end_reason: null, ended_by: null });
    expect(time(row.ended_at)).toBe(24 * HOUR);
    await refused(() => complete(id, at(25 * HOUR)), 'contact_request_not_open');
  });

  it('TC-R1-105-71 no function changes a request that ended', async () => {
    const ends: ((id: string) => Promise<unknown>)[] = [
      (id) => end(id, 'cancelled', at(HOUR), { by: PA2, text: 'Wrong person' }),
      (id) => end(id, 'refused', at(HOUR)),
      (id) => end(id, 'invalid', at(HOUR), { endReason: 'on_hold' }),
      (id) => end(id, 'expired', at(72 * HOUR)),
      (id) => complete(id, at(24 * HOUR)),
    ];
    for (const finish of ends) {
      const id = await open();
      await warned(id, at(0));
      await finish(id);
      await refused(() => complete(id, at(24 * HOUR)), 'contact_request_not_open');
      await refused(() => warned(id, at(HOUR)), 'contact_request_not_open');
      await refused(() => end(id, 'refused', at(HOUR)), 'contact_request_not_open');
      await refused(
        () => end(id, 'cancelled', at(HOUR), { by: PA1, text: 'Again' }),
        'contact_request_not_open',
      );
    }
    expect((await rows()).map((r) => r.state).sort()).toEqual([
      'cancelled',
      'completed',
      'expired',
      'invalid',
      'refused',
    ]);
  });

  it('TC-R1-105-71 end needs the staff member and the text of a cancel, and a known reason', async () => {
    const id = await open();
    const no = (
      state: string | null,
      more: Parameters<typeof end>[3],
      name = 'contact_request_bad_input',
      ms = HOUR,
    ) => refused(() => end(id, state, at(ms), more), name);
    const text = 'Wrong person';
    await no('cancelled', { text }, 'contact_request_staff_not_found');
    await no('cancelled', { text, by: randomUUID() }, 'contact_request_staff_not_found');
    await no('cancelled', { text, by: OFF }, 'contact_request_staff_not_found');
    await no('refused', { by: randomUUID() }, 'contact_request_staff_not_found');
    for (const bad of [null, '', 'x'.repeat(1001)]) await no('cancelled', { by: PA1, text: bad });
    for (const state of [null, 'waiting', 'completed', 'other']) await no(state, {});
    await no('invalid', {});
    await no('invalid', { endReason: 'replaced' });
    await no('invalid', { endReason: 'other' });
    await no('refused', { endReason: 'on_hold' });
    await no('expired', {});
    await no('expired', {}, 'contact_request_bad_input', 72 * HOUR - 1);
    await no('refused', {}, 'contact_request_not_open', 72 * HOUR);
    await no('cancelled', { by: PA1, text }, 'contact_request_not_open', 72 * HOUR);
    await refused(() => end(id, 'refused', null), 'contact_request_bad_input');
    await refused(() => end(null, 'refused', at(HOUR)), 'contact_request_not_open');

    await end(id, 'cancelled', at(HOUR), { by: PA2, text });
    const row = await rowOf(id);
    expect(row).toMatchObject({ state: 'cancelled', ended_by: PA2, end_text: text });
    expect(time(row.ended_at)).toBe(HOUR);
    for (const endReason of ['value_changed', 'value_taken', 'on_hold', 'linked']) {
      const next = await open();
      await end(next, 'invalid', at(72 * HOUR), { endReason });
      expect(await rowOf(next)).toMatchObject({ state: 'invalid', end_reason: endReason });
    }
  });

  it('TC-R1-105-71 the checks of the table refuse each wrong combination, also with a null', async () => {
    const check = async (change: Row, constraint: string): Promise<void> => {
      expect(await constraintOf(insertAsOwner(change)), JSON.stringify(change)).toEqual([
        '23514',
        `contact_request_${constraint}_check`,
      ]);
    };
    const ended = { ended_at: at(HOUR) };
    await check({ new_mobile: null }, 'new_mobile');
    await check({ lost: 'mobile', new_mobile: null, new_email: null }, 'new_mobile');
    await check({ lost: 'email' }, 'new_mobile');
    await check({ new_mobile: '123' }, 'new_mobile');
    await check({ new_email: null }, 'new_email');
    await check({ lost: 'mobile' }, 'new_email');
    await check({ state: 'refused' }, 'end');
    await check({ ...ended }, 'end');
    await check({ ...ended, state: 'invalid' }, 'end_reason');
    await check({ ...ended, state: 'refused', end_reason: 'on_hold' }, 'end_reason');
    await check({ ...ended, state: 'invalid', end_reason: 'other' }, 'end_reason');
    await check({ ...ended, state: 'cancelled' }, 'cancel');
    await check({ ...ended, state: 'cancelled', ended_by: PA1 }, 'cancel');
    await check({ ...ended, state: 'cancelled', end_text: 'Wrong person' }, 'cancel');
    await check({ warned_at: at(0) }, 'wait');
    await check({ completable_from: at(0) }, 'wait');
    await check({ warned_at: at(0), completable_from: at(0) }, 'wait');
    await check({ expires_at: at(73 * HOUR) }, 'expiry');
    expect(await rows()).toEqual([]);
    await insertAsOwner({ warned_at: at(0), completable_from: at(24 * HOUR) });
  });

  it('TC-R1-105-71 a change of the account ends the open request as value_changed', async () => {
    const change = (column: 'mobile' | 'email', value: string, ms: number) =>
      asApp((client) => setContact(client, column, value, at(ms)));
    const first = await open();
    const other = await open({ account: A2.id });
    // The same value and another column change nothing.
    await change('mobile', A1.mobile, HOUR);
    await asApp((client) =>
      client.query('update candidate_account set password_hash = $2 where id = $1', [
        A1.id,
        fakeHash(),
      ]),
    );
    expect((await rowOf(first)).state).toBe('waiting');
    await change('mobile', '9876500009', HOUR);
    const row = await rowOf(first);
    expect(row).toMatchObject({ state: 'invalid', end_reason: 'value_changed', ended_by: null });
    expect(time(row.ended_at)).toBe(HOUR);
    expect((await rowOf(other)).state).toBe('waiting');

    // The end is never before the request.
    const second = await open({ now: at(3 * HOUR) });
    await change('email', 'other.a1@example.test', 2 * HOUR);
    const late = await rowOf(second);
    expect(late).toMatchObject({ state: 'invalid', end_reason: 'value_changed' });
    expect(time(late.ended_at)).toBe(3 * HOUR);
    // An ended request stays as it is.
    expect(await rowOf(first)).toEqual(row);

    // The change that a completion makes in the same transaction leaves the request completed.
    const third = await open({ now: at(4 * HOUR) });
    await warned(third, at(4 * HOUR));
    await asApp(async (client) => {
      await client.query('select contact_request_complete($1, $2)', [third, at(28 * HOUR)]);
      await client.query(
        'update candidate_account set mobile = $2, email = $3, updated_at = $4 where id = $1',
        [A1.id, N1, E1, at(28 * HOUR)],
      );
    });
    expect((await rowOf(third)).state).toBe('completed');
  });

  it('TC-R1-105-71 a change of the account after the 72 hours leaves the request expired', async () => {
    const first = await open();
    await asApp((client) => setContact(client, 'mobile', '9876500009', at(72 * HOUR - 1)));
    expect(await rowOf(first)).toMatchObject({ state: 'invalid', end_reason: 'value_changed' });

    const second = await open({ now: at(100 * HOUR) });
    await asApp((client) => setContact(client, 'mobile', A1.mobile, at(172 * HOUR)));
    const row = await rowOf(second);
    expect(row).toMatchObject({ state: 'expired', end_reason: null, ended_by: null });
    expect(time(row.ended_at)).toBe(172 * HOUR);

    const third = await open({ now: at(200 * HOUR) });
    await asApp((client) => setContact(client, 'mobile', '9876500009', at(500 * HOUR)));
    const late = await rowOf(third);
    expect(late).toMatchObject({ state: 'expired', end_reason: null, ended_by: null });
    expect(time(late.ended_at)).toBe(272 * HOUR);
  });

  it('TC-R1-105-71 complete compares the old values with the account, also when the trigger is off', async () => {
    for (const [column, value] of [
      ['mobile', '9876500009'],
      ['email', 'other.a1@example.test'],
    ] as const) {
      const id = await open();
      await warned(id, at(0));
      await asOwner(async (client) => {
        await client.query(
          'alter table candidate_account disable trigger contact_request_account_changed',
        );
        await setContact(client, column, value, at(0));
        await client.query(
          'alter table candidate_account enable trigger contact_request_account_changed',
        );
      });
      await refused(() => complete(id, at(24 * HOUR)), 'contact_request_value_changed');
      await end(id, 'invalid', at(24 * HOUR), { endReason: 'value_changed' });
    }
  });

  it('TC-R1-105-71 no function takes a wait time as a parameter', async () => {
    const names = await withAdmin(world, CENTRAL, async (client) => {
      const result = await client.query<{ names: string[] | null }>(
        "select proargnames as names from pg_proc where proname like 'contact\\_request\\_%'",
      );
      return result.rows.flatMap((r) => r.names ?? []);
    });
    expect(names).toContain('p_now');
    for (const name of ['p_completable_from', 'p_expires_at', 'p_warned_at']) {
      expect(names).not.toContain(name);
    }
  });
});

describe('R1-105 the migration of contact_request', () => {
  it('TC-R1-105-72 the migration passes on a database with accounts, and the second run changes nothing', async () => {
    await world.stateR();
    const before = (await readdir(CENTRAL_DIR))
      .filter((file) => file.endsWith('.sql'))
      .map((file) => file.slice(0, -'.sql'.length))
      .filter((name) => name < CONTACT_REQUEST_MIGRATION);
    const dir = await testFolder('central', {}, undefined, { only: before });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: dir });
    await seed();
    const accounts = () =>
      withAdmin(world, CENTRAL, async (client) => {
        // Without the nulls: the columns of 0036 (R1-116) are new and null here.
        const result = await client.query<{ row: Row }>(
          'select jsonb_strip_nulls(to_jsonb(a)) as row from candidate_account a order by id',
        );
        return result.rows;
      });
    const old = await accounts();
    expect(old).toHaveLength(2);

    expect((await migrateCentral({ url: world.migratorUrl })).applied).toContain(
      CONTACT_REQUEST_MIGRATION,
    );
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
    expect(await accounts()).toEqual(old);

    await withAdmin(world, CENTRAL, async (client) => {
      const triggers = await client.query<{ name: string; enabled: string }>(
        'select tgname as name, tgenabled::text as enabled from pg_trigger where tgrelid = \'public.contact_request\'::regclass and not tgisinternal order by tgname collate "C"',
      );
      expect(triggers.rows).toEqual([
        { name: 'audit_delete_guard', enabled: 'O' },
        { name: 'audit_row', enabled: 'O' },
        { name: 'audit_truncate', enabled: 'O' },
      ]);
      expect((await client.query('select * from audit_trigger_problems()')).rows).toEqual([]);
      const source = await client.query<{ prosrc: string }>(
        "select prosrc from pg_proc where oid = 'public.audit_record_change()'::regprocedure",
      );
      const oneSpace = (text = ''): string => text.replace(/\s+/g, ' ').trim();
      expect(oneSpace(source.rows[0]?.prosrc)).toBe(
        oneSpace(
          auditRecordChangeSource(REDACTION_LISTS.at(-1)?.columns, REDACTION_LISTS.at(-1)?.logins),
        ),
      );
    });
    const url = new URL(world.adminUrl);
    url.pathname = `/${CENTRAL}`;
    const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
    pool.on('error', () => undefined);
    const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
    try {
      expect(await auditTriggerProblems(db)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-105-72 the change log has a marker in place of the contact values and the proof', async () => {
    await world.stateC();
    await seed();
    const proof = `REF-${randomBytes(6).toString('hex')}`;
    const id = await open({ ...MOBILE_ONLY, proof });
    await warned(id, at(0));
    const changes = await withAdmin(world, CENTRAL, async (client) => {
      const result = await client.query<{ operation: string; old_row: Row | null; new_row: Row }>(
        "select operation, old_row, new_row from audit_change where table_name = 'contact_request' order by id",
      );
      return result.rows;
    });
    expect(changes.map((c) => c.operation)).toEqual(['INSERT', 'UPDATE']);
    const marker = (changed: boolean) => ({ redacted: true, changed });
    for (const [index, change] of changes.entries()) {
      expect(change.new_row).toMatchObject({
        id,
        old_mobile: marker(index === 0),
        old_email: marker(index === 0),
        new_mobile: marker(index === 0),
        new_email: null,
        proof_reference: marker(index === 0),
        state: 'waiting',
      });
    }
    const text = JSON.stringify(changes);
    for (const value of [A1.mobile, A1.email, N1, proof]) expect(text).not.toContain(value);
  });

  // R1-117: a later file replaces the audit function for the login prb_admin. It must keep the
  // redaction list of this file.
  it('TC-R1-117-18 after all migrations no contact value of a request is in clear in the change log, for the 2 logins', async () => {
    for (const login of [APP, ADMIN]) {
      await world.stateC();
      await seed();
      const proof = `REF-${randomBytes(6).toString('hex')}`;
      await asLogin(login, (client) => openWith(client, { proof }));
      const changes = await withAdmin(world, CENTRAL, async (client) => {
        const result = await client.query<{ db_user: string; new_row: Row; text: string }>(
          "select db_user, new_row, concat(old_row, new_row) as text from audit_change where table_name = 'contact_request'",
        );
        return result.rows;
      });
      expect(changes, login.user).toHaveLength(1);
      expect(changes[0]?.db_user).toBe(login.user);
      const marker = { redacted: true, changed: true };
      expect(changes[0]?.new_row, login.user).toMatchObject({
        old_mobile: marker,
        old_email: marker,
        new_mobile: marker,
        new_email: marker,
        proof_reference: marker,
      });
      for (const value of [A1.mobile, A1.email, N1, E1, proof]) {
        expect(changes[0]?.text, login.user).not.toContain(value);
      }
    }
  });
});
