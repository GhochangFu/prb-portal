// R1-04 migration 0003, drive part 2: the version trigger and the outbox trigger of application.
// An audited change is a change as prb_app in inCandidateActor, in its own transaction.
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DriveDatabase } from '../src/schema.js';
import { inCandidateActor, inTestActor } from './support/actor.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { describeSchema } from './support/schema-description.js';
import { createLogin } from './support/sql.js';
import {
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  SQL_WRITER_1,
  startWorld,
  type World,
} from './support/world.js';

type Row = Record<string, unknown>;
type Trx = Transaction<DriveDatabase>;

interface Application {
  applicationNo: string;
  candidateId: string | null;
  state: string;
  paymentState: string | null;
  caste: string | null;
  gender: string | null;
  district: string | null;
  post: string | null;
}

// The values of F1 and F2 of @prb/test-world. This package cannot import @prb/test-world (it
// imports @prb/db).
const F1: readonly Application[] = [
  {
    applicationNo: 'A-0001',
    candidateId: 'cand-0001',
    state: 'submitted',
    paymentState: 'paid',
    caste: 'SC',
    gender: 'M',
    district: 'Kolkata',
    post: 'Constable',
  },
  {
    applicationNo: 'A-0002',
    candidateId: 'cand-0002',
    state: 'submitted',
    paymentState: 'pending',
    caste: 'SC',
    gender: 'M',
    district: 'Kolkata',
    post: 'Constable',
  },
  {
    applicationNo: 'A-0003',
    candidateId: 'cand-0003',
    state: 'draft',
    paymentState: null,
    caste: 'UR',
    gender: 'F',
    district: 'Howrah',
    post: 'Constable',
  },
  {
    applicationNo: 'A-0004',
    candidateId: 'cand-0004',
    state: 'submitted',
    paymentState: 'paid',
    caste: 'OBC-A',
    gender: 'F',
    district: 'পূর্ব মেদিনীপুর',
    post: 'Lady Constable',
  },
  {
    applicationNo: 'A-0005',
    candidateId: 'cand-0005',
    state: 'draft',
    paymentState: null,
    caste: null,
    gender: null,
    district: null,
    post: null,
  },
  {
    applicationNo: 'A-0006',
    candidateId: 'cand-0006',
    state: 'submitted',
    paymentState: 'paid',
    caste: 'SC',
    gender: 'M',
    district: 'Kolkata',
    post: 'Constable',
  },
];
const F2: readonly Application[] = [
  {
    applicationNo: 'B-0001',
    candidateId: 'cand-0001',
    state: 'submitted',
    paymentState: 'paid',
    caste: 'ST',
    gender: 'M',
    district: 'Darjeeling',
    post: 'SI',
  },
  {
    applicationNo: 'B-0002',
    candidateId: 'cand-0007',
    state: 'submitted',
    paymentState: 'paid',
    caste: 'ST',
    gender: 'M',
    district: 'Darjeeling',
    post: 'SI',
  },
];

const PAYLOAD_KEYS = [
  'application_id',
  'application_no',
  'application_state',
  'candidate_id',
  'changed_at',
  'config_version',
  'current_stage',
  'deleted',
  'edit_count',
  'payment_state',
  'version',
];

let world: World;
const opened: Kysely<DriveDatabase>[] = [];

beforeAll(async () => {
  world = await startWorld();
});

afterEach(async () => {
  for (const db of opened.splice(0)) await db.destroy();
});

afterAll(async () => {
  await world.stop();
});

// A Kysely of the login on a drive database. afterEach destroys it.
function loginDb(user: string, password: string, code: string, max: number): Kysely<DriveDatabase> {
  const pool = new pg.Pool({ connectionString: world.urlFor(user, password, driveDb(code)), max });
  pool.on('error', () => undefined);
  const db = new Kysely<DriveDatabase>({ dialect: new PostgresDialect({ pool }) });
  opened.push(db);
  return db;
}

// A Kysely of prb_app on a drive database. afterEach destroys it.
function appDb(code: string, max = 1): Kysely<DriveDatabase> {
  return loginDb('prb_app', APP_PASSWORD, code, max);
}

// A Kysely of prb_migrator (member of prb_owner) on a drive database. prb_app has no DELETE on
// application (R1-04 Q6 answer (2026-12-07), drive migration 0004): a privileged login deletes.
function migratorDb(code: string): Kysely<DriveDatabase> {
  return loginDb('prb_migrator', MIGRATOR_PASSWORD, code, 1);
}

async function insertOne(trx: Trx, r: Application): Promise<void> {
  await trx
    .insertInto('application')
    .values({
      application_no: r.applicationNo,
      name: `Test ${r.applicationNo}`,
      candidate_id: r.candidateId,
      state: r.state,
      stage: 'application',
      payment_state: r.paymentState,
      caste: r.caste,
      gender: r.gender,
      district: r.district,
      post: r.post,
    })
    .execute();
}

// 1 audited insert for each row, in order.
async function insertRows(db: Kysely<DriveDatabase>, rows: readonly Application[]): Promise<void> {
  for (const r of rows) await inCandidateActor(db, (trx) => insertOne(trx, r));
}

// State B1: state B, and F1 in drive_a with audited inserts. The Kysely of prb_app on drive_a.
async function stateB1(): Promise<Kysely<DriveDatabase>> {
  await world.drives('drive_a', 'drive_b');
  const db = appDb('drive_a');
  await insertRows(db, F1);
  return db;
}

function application(no: string): Application {
  const found = [...F1, ...F2].find((r) => r.applicationNo === no);
  if (found === undefined) throw new Error(`no fixture ${no}`);
  return found;
}

// The rows of a query of fn, as the superuser on the drive database.
async function rowsOf<T extends Row>(
  code: string,
  fn: (client: pg.Client) => Promise<pg.QueryResult<T>>,
): Promise<T[]> {
  return withAdmin(world, driveDb(code), async (client) => (await fn(client)).rows);
}

interface OutboxRow {
  id: number;
  application_id: number;
  version: number;
  payload: Row;
  processed_at: Date | null;
}

// The outbox rows in id order, all or those of 1 application.
async function outbox(code: string, applicationNo?: string): Promise<OutboxRow[]> {
  return rowsOf(code, (c) =>
    c.query<OutboxRow & Row>(
      'select o.id::int as id, o.application_id::int as application_id, o.version::int as version, o.payload, o.processed_at from summary_outbox o where $1::text is null or o.application_id = (select a.id from application a where a.application_no = $1) order by o.id',
      [applicationNo ?? null],
    ),
  );
}

async function outboxCount(code = 'drive_a'): Promise<number> {
  const rows = await rowsOf(code, (c) =>
    c.query<{ n: number }>('select count(*)::int as n from summary_outbox'),
  );
  return rows[0]?.n ?? -1;
}

interface SummaryState {
  summary_version: string;
  changed_at: string; // text: the microseconds stay
}

async function summaryOf(no: string, code = 'drive_a'): Promise<SummaryState | undefined> {
  const rows = await rowsOf(code, (c) =>
    c.query<SummaryState & Row>(
      'select summary_version::text as summary_version, changed_at::text as changed_at from application where application_no = $1',
      [no],
    ),
  );
  return rows[0];
}

async function maxChangeId(code = 'drive_a'): Promise<number> {
  const rows = await rowsOf(code, (c) =>
    c.query<{ n: number }>('select coalesce(max(id), 0)::int as n from audit_change'),
  );
  return rows[0]?.n ?? -1;
}

async function changesAfter(from: number, code = 'drive_a'): Promise<Row[]> {
  return rowsOf(code, (c) =>
    c.query<Row>(
      "select id::int as id, txid::text as txid, table_name, operation, db_user, actor_id, actor_role, request_id, new_row ->> 'id' as row_id from audit_change where id > $1 order by id",
      [from],
    ),
  );
}

// The payload of the summary values of an application of F1 or F2.
function payloadOf(no: string, id: number, version: number, change: Row = {}): Row {
  const r = application(no);
  return {
    application_id: id,
    application_no: r.applicationNo,
    candidate_id: r.candidateId,
    application_state: r.state,
    payment_state: r.paymentState,
    current_stage: 'application',
    changed_at: expect.any(String),
    version,
    deleted: false,
    edit_count: 0,
    config_version: null,
    ...change,
  };
}

// True if the changed_at of each outbox row is the changed_at of its application when the row
// has the version of the application.
async function changedAtMatches(code = 'drive_a'): Promise<boolean[]> {
  const rows = await rowsOf(code, (c) =>
    c.query<{ ok: boolean }>(
      "select (o.payload ->> 'changed_at')::timestamptz = a.changed_at as ok from summary_outbox o join application a on a.id = o.application_id where o.version = a.summary_version order by o.id",
    ),
  );
  return rows.map((r) => r.ok);
}

// sql_writer_1: CONNECT on prb_drive_drive_a and only SELECT, UPDATE on application.
async function ensureWriter(): Promise<void> {
  await withAdmin(world, 'postgres', async (admin) => {
    const found = await admin.query("select 1 from pg_roles where rolname = 'sql_writer_1'");
    if (found.rows.length === 0) await createLogin(admin, SQL_WRITER_1);
    await admin.query('grant connect on database prb_drive_drive_a to sql_writer_1');
  });
  await withAdmin(world, driveDb('drive_a'), async (admin) => {
    await admin.query('grant select, update on application to sql_writer_1');
  });
}

interface TriggerRow {
  table: string;
  name: string;
  enabled: string;
  type: number;
}

async function triggersOf(database: string): Promise<TriggerRow[]> {
  return withAdmin(world, database, async (client) => {
    const result = await client.query<TriggerRow>(
      'select c.relname as "table", t.tgname as name, t.tgenabled::text as enabled, t.tgtype::int as type from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = \'public\'::regnamespace and not t.tgisinternal order by c.relname collate "C", t.tgname collate "C"',
    );
    return result.rows;
  });
}

function namesOn(triggers: TriggerRow[], table: string): string[] {
  return triggers.filter((t) => t.table === table).map((t) => t.name);
}

describe('the version trigger and the outbox trigger', () => {
  it('TC-R1-04-02 the triggers and the functions of the drive database', async () => {
    await world.drives('drive_a', 'drive_b');
    for (const code of ['drive_a', 'drive_b']) {
      const triggers = (await triggersOf(driveDb(code))).filter((t) => t.table === 'application');
      expect(
        triggers.map((t) => [t.name, t.enabled]),
        code,
      ).toEqual([
        ['audit_delete_guard', 'O'],
        ['audit_row', 'O'],
        ['audit_truncate', 'O'],
        // R1-17 item gate R2: the todo list of the documents sweep (enabled always).
        ['document_todo', 'A'],
        ['summary_outbox', 'O'],
        ['summary_outbox_delete', 'O'],
        ['summary_version', 'O'],
      ]);
      // tgtype: 1 row, 2 before, 4 insert, 8 delete, 16 update.
      expect(triggers.find((t) => t.name === 'summary_version')?.type, code).toBe(23);
      expect(triggers.find((t) => t.name === 'summary_outbox')?.type, code).toBe(21);
      // Item plan L6: the delete trigger, with the same function.
      expect(triggers.find((t) => t.name === 'summary_outbox_delete')?.type, code).toBe(9);
      const functionOf = await rowsOf(code, (c) =>
        c.query<{ fn: string }>(
          "select t.tgfoid::regproc::text as fn from pg_trigger t where t.tgrelid = 'application'::regclass and t.tgname = 'summary_outbox_delete'",
        ),
      );
      expect(functionOf, code).toEqual([{ fn: 'summary_outbox_write' }]);

      const functions = await rowsOf(code, (c) =>
        c.query<{
          name: string;
          owner: string;
          prosecdef: boolean;
          proconfig: string[] | null;
        }>(
          "select p.proname as name, pg_get_userbyid(p.proowner) as owner, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('summary_version_set', 'summary_outbox_write') order by p.proname collate \"C\"",
        ),
      );
      expect(
        functions.map((f) => [f.name, f.owner]),
        code,
      ).toEqual([
        ['summary_outbox_write', 'prb_owner'],
        ['summary_version_set', 'prb_owner'],
      ]);
      const writer = functions.find((f) => f.name === 'summary_outbox_write');
      expect(writer?.prosecdef, code).toBe(true);
      expect(writer?.proconfig, code).toContain('search_path=public, pg_temp');

      for (const role of ['public', 'prb_app', 'prb_read']) {
        for (const fn of ['summary_version_set()', 'summary_outbox_write()']) {
          const rows = await rowsOf(code, (c) =>
            c.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') as ok", [
              role,
              fn,
            ]),
          );
          expect(rows, `${code} ${role} ${fn}`).toEqual([{ ok: false }]);
        }
      }
    }
    const schemaA = await withAdmin(world, driveDb('drive_a'), describeSchema);
    const schemaB = await withAdmin(world, driveDb('drive_b'), describeSchema);
    expect(schemaA).toEqual(schemaB);
  });

  it('TC-R1-04-09 an insert writes 1 outbox row in the same transaction, and both are audited', async () => {
    await world.drives('drive_a', 'drive_b');
    const db = appDb('drive_a');
    const from = await maxChangeId();
    await inCandidateActor(db, (trx) => insertOne(trx, application('A-0001')));

    expect((await summaryOf('A-0001'))?.summary_version).toBe('1');
    const rows = await outbox('drive_a');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ application_id: 1, version: 1, processed_at: null });
    const payload = rows[0]?.payload ?? {};
    expect(Object.keys(payload).sort()).toEqual(PAYLOAD_KEYS);
    expect(payload).toEqual(payloadOf('A-0001', 1, 1));
    expect(await changedAtMatches()).toEqual([true]);

    const changes = await changesAfter(from);
    expect(changes.map((c) => [c.table_name, c.operation])).toEqual([
      ['application', 'INSERT'],
      ['summary_outbox', 'INSERT'],
    ]);
    for (const change of changes) {
      expect(change).toMatchObject({
        txid: changes[0]?.txid,
        db_user: 'prb_app',
        actor_id: 'cand-0001',
        request_id: 'req-0001',
      });
    }
  });

  it('TC-R1-04-10 an update of a summary column adds 1 to the version', async () => {
    const db = await stateB1();
    const before = await summaryOf('A-0002');
    const count = await outboxCount();
    await inCandidateActor(db, (trx) =>
      trx
        .updateTable('application')
        .set({ payment_state: 'paid' })
        .where('application_no', '=', 'A-0002')
        .execute(),
    );

    expect((await summaryOf('A-0002'))?.summary_version).toBe('2');
    const later = await rowsOf('drive_a', (c) =>
      c.query<{ later: boolean }>(
        "select changed_at > $1::timestamptz as later from application where application_no = 'A-0002'",
        [before?.changed_at],
      ),
    );
    expect(later).toEqual([{ later: true }]);
    const rows = await outbox('drive_a');
    expect(rows).toHaveLength(count + 1);
    expect(rows.at(-1)).toMatchObject({ application_id: 2, version: 2 });
    expect(rows.at(-1)?.payload).toEqual(
      payloadOf('A-0002', 2, 2, { payment_state: 'paid', version: 2 }),
    );
    expect((await changedAtMatches()).every((ok) => ok)).toBe(true);
  });

  const OTHER_COLUMNS: [string, (trx: Trx) => Promise<unknown>][] = [
    [
      'extra_fields',
      (trx) =>
        trx
          .updateTable('application')
          .set({ extra_fields: { father_occupation: 'Farmer' } })
          .where('application_no', '=', 'A-0002')
          .executeTakeFirstOrThrow(),
    ],
    [
      'name',
      (trx) =>
        trx
          .updateTable('application')
          .set({ name: 'Rahim Sk' })
          .where('application_no', '=', 'A-0002')
          .executeTakeFirstOrThrow(),
    ],
    [
      'caste',
      (trx) =>
        trx
          .updateTable('application')
          .set({ caste: 'ST' })
          .where('application_no', '=', 'A-0002')
          .executeTakeFirstOrThrow(),
    ],
    [
      'gender',
      (trx) =>
        trx
          .updateTable('application')
          .set({ gender: 'F' })
          .where('application_no', '=', 'A-0002')
          .executeTakeFirstOrThrow(),
    ],
    [
      'district',
      (trx) =>
        trx
          .updateTable('application')
          .set({ district: 'Howrah' })
          .where('application_no', '=', 'A-0002')
          .executeTakeFirstOrThrow(),
    ],
    [
      'post',
      (trx) =>
        trx
          .updateTable('application')
          .set({ post: 'SI' })
          .where('application_no', '=', 'A-0002')
          .executeTakeFirstOrThrow(),
    ],
    [
      'payment_state (the same value)',
      (trx) =>
        trx
          .updateTable('application')
          .set({ payment_state: 'pending' })
          .where('application_no', '=', 'A-0002')
          .executeTakeFirstOrThrow(),
    ],
  ];

  it.each(OTHER_COLUMNS)(
    'TC-R1-04-11 an update of another column writes no outbox row: %s',
    async (_label, update) => {
      const db = await stateB1();
      const before = await summaryOf('A-0002');
      expect(before?.summary_version).toBe('1');
      const count = await outboxCount();

      const result = await inCandidateActor(db, update);
      expect(result).toMatchObject({ numUpdatedRows: 1n });

      expect(await summaryOf('A-0002')).toEqual(before);
      expect(await outboxCount()).toBe(count);
    },
  );

  it('TC-R1-04-12 more changes in 1 transaction, more rows in 1 statement', async () => {
    const db = await stateB1();

    // (a) 2 summary columns in 1 statement: 1 outbox row.
    let count = await outboxCount();
    await inCandidateActor(db, (trx) =>
      trx
        .updateTable('application')
        .set({ state: 'submitted', payment_state: 'pending' })
        .where('application_no', '=', 'A-0003')
        .execute(),
    );
    expect(await outboxCount()).toBe(count + 1);
    expect((await outbox('drive_a', 'A-0003')).map((r) => r.version)).toEqual([1, 2]);
    expect((await summaryOf('A-0003'))?.summary_version).toBe('2');

    // (b) 2 statements in 1 transaction: 2 outbox rows.
    count = await outboxCount();
    const from = await maxChangeId();
    await inCandidateActor(db, async (trx) => {
      await trx
        .updateTable('application')
        .set({ payment_state: 'paid' })
        .where('application_no', '=', 'A-0003')
        .execute();
      await trx
        .updateTable('application')
        .set({ stage: 'scrutiny' })
        .where('application_no', '=', 'A-0003')
        .execute();
    });
    expect(await outboxCount()).toBe(count + 2);
    const rowsB = (await outbox('drive_a', 'A-0003')).slice(2);
    expect(rowsB.map((r) => r.version)).toEqual([3, 4]);
    expect(rowsB[1]?.payload).toMatchObject({ payment_state: 'paid', current_stage: 'scrutiny' });
    const outboxChanges = (await changesAfter(from)).filter(
      (c) => c.table_name === 'summary_outbox',
    );
    expect(outboxChanges.map((c) => Number(c.row_id))).toEqual(rowsB.map((r) => r.id));
    expect(new Set(outboxChanges.map((c) => c.txid)).size).toBe(1);

    // (c) 1 statement on 3 rows: 3 outbox rows.
    count = await outboxCount();
    await inCandidateActor(db, (trx) =>
      trx
        .updateTable('application')
        .set({ stage: 'closed' })
        .where('application_no', 'in', ['A-0001', 'A-0002', 'A-0004'])
        .execute(),
    );
    const rowsC = (await outbox('drive_a')).slice(count);
    expect(rowsC).toHaveLength(3);
    expect(
      rowsC
        .map((r) => r.payload)
        .sort((x, y) => String(x.application_no).localeCompare(String(y.application_no))),
    ).toEqual(
      [
        ['A-0001', 1],
        ['A-0002', 2],
        ['A-0004', 4],
      ].map(([no, id]) =>
        payloadOf(String(no), Number(id), 2, { current_stage: 'closed', version: 2 }),
      ),
    );
    expect(rowsC.map((r) => r.version)).toEqual([2, 2, 2]);
  });

  it('TC-R1-04-13 a rollback removes the outbox row', async () => {
    const db = await stateB1();
    const counts = async (): Promise<Row[]> =>
      rowsOf('drive_a', (c) =>
        c.query<Row>(
          'select (select count(*) from summary_outbox)::int as outbox, (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change',
        ),
      );
    const before = await counts();

    // (a) An error of fn rolls back the insert and its outbox row.
    const error = await rejection(
      inCandidateActor(db, async (trx) => {
        await insertOne(trx, {
          ...application('A-0001'),
          applicationNo: 'A-0007',
          candidateId: 'cand-0008',
        });
        throw new Error('stop');
      }),
    );
    expect(error).toMatchObject({ message: 'stop' });
    expect(
      await rowsOf('drive_a', (c) =>
        c.query<Row>("select 1 from application where application_no = 'A-0007'"),
      ),
    ).toEqual([]);
    expect(await counts()).toEqual(before);

    // (b) A rollback to a savepoint removes the outbox row of the update only.
    await inCandidateActor(db, async (trx) => {
      await insertOne(trx, {
        ...application('A-0003'),
        applicationNo: 'A-0008',
        candidateId: 'cand-0009',
      });
      await sql`savepoint s1`.execute(trx);
      await trx
        .updateTable('application')
        .set({ payment_state: 'pending' })
        .where('application_no', '=', 'A-0008')
        .execute();
      await sql`rollback to savepoint s1`.execute(trx);
    });
    expect((await summaryOf('A-0008'))?.summary_version).toBe('1');
    expect(
      await rowsOf('drive_a', (c) =>
        c.query<Row>("select payment_state from application where application_no = 'A-0008'"),
      ),
    ).toEqual([{ payment_state: null }]);
    const rows = await outbox('drive_a', 'A-0008');
    expect(rows.map((r) => r.version)).toEqual([1]);
    expect(rows[0]?.payload).toMatchObject({ application_no: 'A-0008', payment_state: null });
  });

  it('TC-R1-04-14 a failed statement writes no outbox row', async () => {
    const db = await stateB1();
    const count = await outboxCount();

    expect(
      await sqlState(
        inCandidateActor(db, (trx) =>
          insertOne(trx, { ...application('A-0001'), candidateId: 'cand-0010' }),
        ),
      ),
    ).toBe('23505');
    expect(
      await sqlState(
        inCandidateActor(db, (trx) =>
          trx
            .updateTable('application')
            .set({ application_no: 'A-0001' })
            .where('application_no', '=', 'A-0002')
            .execute(),
        ),
      ),
    ).toBe('23505');

    expect((await summaryOf('A-0002'))?.summary_version).toBe('1');
    expect(await outboxCount()).toBe(count);
  });

  it('TC-R1-04-15 a caller cannot give a version or a time', async () => {
    const db = await stateB1();
    const t1 = (await summaryOf('A-0001'))?.changed_at;
    expect((await summaryOf('A-0001'))?.summary_version).toBe('1');

    // 1: an insert with a version and a time.
    await inCandidateActor(db, (trx) =>
      sql`insert into application (application_no, name, candidate_id, summary_version, changed_at) values (${'A-0009'}, ${'Test A-0009'}, ${'cand-0011'}, ${50}, ${'2000-01-01T00:00:00Z'})`.execute(
        trx,
      ),
    );
    expect((await summaryOf('A-0009'))?.summary_version).toBe('1');
    expect(
      await rowsOf('drive_a', (c) =>
        c.query<Row>(
          "select changed_at > now() - interval '1 minute' and changed_at <= now() as recent from application where application_no = 'A-0009'",
        ),
      ),
    ).toEqual([{ recent: true }]);
    expect((await outbox('drive_a', 'A-0009')).map((r) => r.version)).toEqual([1]);

    // 2 and 3: an update of only the version or only the time has no effect.
    const count = await outboxCount();
    await inCandidateActor(db, (trx) =>
      sql`update application set summary_version = ${100} where application_no = ${'A-0001'}`.execute(
        trx,
      ),
    );
    expect(await summaryOf('A-0001')).toEqual({ summary_version: '1', changed_at: t1 });
    await inCandidateActor(db, (trx) =>
      sql`update application set changed_at = ${'2000-01-01T00:00:00Z'} where application_no = ${'A-0001'}`.execute(
        trx,
      ),
    );
    expect(await summaryOf('A-0001')).toEqual({ summary_version: '1', changed_at: t1 });
    expect(await outboxCount()).toBe(count);

    // 4: a version with a change of a summary value.
    await inCandidateActor(db, (trx) =>
      sql`update application set summary_version = ${0}, payment_state = ${'failed'} where application_no = ${'A-0001'}`.execute(
        trx,
      ),
    );
    expect((await summaryOf('A-0001'))?.summary_version).toBe('2');
    const rows = (await outbox('drive_a')).slice(count);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ application_id: 1, version: 2 });
    expect(rows[0]?.payload).toMatchObject({ payment_state: 'failed', version: 2 });
  });

  it('TC-R1-04-16 (SQL part) a change with SQL by a named person writes the outbox row', async () => {
    await stateB1();
    await ensureWriter();
    const count = await outboxCount();
    const from = await maxChangeId();

    await withLogin(world, SQL_WRITER_1, driveDb('drive_a'), async (writer) => {
      const result = await writer.query(
        "update application set payment_state = 'paid' where application_no = 'A-0002'",
      );
      expect(result.rowCount).toBe(1);
    });

    expect((await summaryOf('A-0002'))?.summary_version).toBe('2');
    const rows = (await outbox('drive_a')).slice(count);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ application_id: 2, version: 2 });
    expect(rows[0]?.payload).toMatchObject({ payment_state: 'paid', version: 2 });
    const changes = await changesAfter(from);
    expect(changes.map((c) => [c.table_name, c.operation, c.db_user, c.actor_id])).toEqual([
      ['application', 'UPDATE', 'sql_writer_1', null],
      ['summary_outbox', 'INSERT', 'sql_writer_1', null],
    ]);

    const body = JSON.stringify(
      payloadOf('A-0002', 2, 9, { changed_at: '2026-12-06T04:45:30+00:00' }),
    );
    await withLogin(world, SQL_WRITER_1, driveDb('drive_a'), async (writer) => {
      expect(
        await sqlState(
          writer.query(
            'insert into summary_outbox (application_id, version, payload) values (2, 9, $1::jsonb)',
            [body],
          ),
        ),
        'insert',
      ).toBe('42501');
      expect(
        await sqlState(writer.query('update summary_outbox set processed_at = now()')),
        'update',
      ).toBe('42501');
    });
  });

  it('TC-R1-04-17 (SQL part) 20 updates of 1 row at the same time give the versions 2 to 21', async () => {
    await stateB1();
    const db = appDb('drive_a', 20);
    const states = Array.from({ length: 20 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);

    // An admin session holds the lock of the row, so the 20 updates wait at the same time. The
    // admin lets them go when each of the 20 sessions waits for a lock.
    const admin = await world.admin(driveDb('drive_a'));
    try {
      await admin.query('begin');
      await admin.query("select 1 from application where application_no = 'A-0001' for update");
      const updates = states.map((state) =>
        inCandidateActor(db, (trx) =>
          trx
            .updateTable('application')
            .set({ payment_state: state })
            .where('application_no', '=', 'A-0001')
            .execute(),
        ),
      );
      const settled = Promise.allSettled(updates);
      await waitForLockWaiters(20);
      await admin.query('commit');
      const results = await settled;
      expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    } finally {
      await admin.end();
    }

    expect((await summaryOf('A-0001'))?.summary_version).toBe('21');
    const rows = await outbox('drive_a', 'A-0001');
    expect(rows.map((r) => r.version)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
    const last = await rowsOf('drive_a', (c) =>
      c.query<{ payment_state: string }>(
        "select payment_state from application where application_no = 'A-0001'",
      ),
    );
    expect(states).toContain(last[0]?.payment_state);
    expect(rows.at(-1)?.payload).toMatchObject({
      version: 21,
      payment_state: last[0]?.payment_state,
    });
  });

  it('TC-R1-04-18 a second application of a candidate writes no outbox row', async () => {
    const dbA = await stateB1();
    const dbB = appDb('drive_b');
    await insertRows(dbB, F2);
    const countA = await outboxCount('drive_a');

    const error = await rejection(
      inCandidateActor(dbA, (trx) =>
        insertOne(trx, { ...application('A-0001'), applicationNo: 'A-0010' }),
      ),
    );
    expect(error).toMatchObject({ code: '23505', constraint: 'application_candidate_id_key' });
    expect(await outboxCount('drive_a')).toBe(countA);
    expect(
      await rowsOf('drive_a', (c) =>
        c.query<Row>("select 1 from summary_outbox where payload ->> 'application_no' = 'A-0010'"),
      ),
    ).toEqual([]);

    await inCandidateActor(dbB, (trx) =>
      insertOne(trx, {
        ...application('B-0001'),
        applicationNo: 'B-0003',
        candidateId: 'cand-0002',
      }),
    );
    for (const no of ['A-0011', 'A-0012']) {
      await inCandidateActor(dbA, (trx) =>
        insertOne(trx, { ...application('A-0005'), applicationNo: no, candidateId: null }),
      );
    }
    expect((await outbox('drive_b', 'B-0003')).map((r) => r.version)).toEqual([1]);
    expect((await outbox('drive_a', 'A-0011')).map((r) => r.version)).toEqual([1]);
    expect((await outbox('drive_a', 'A-0012')).map((r) => r.version)).toEqual([1]);
  });

  // Item plan L6: a delete is a change of the drive database (§6.4 rule 2).
  it('TC-R1-04-72 a delete writes 1 outbox row with deleted true, and both are audited', async () => {
    await stateB1();
    const db = migratorDb('drive_a');
    expect((await summaryOf('A-0003'))?.summary_version).toBe('1');
    const count = await outboxCount();
    const from = await maxChangeId();

    // R1-42: a privileged delete needs a reason (trigger audit_delete_guard): the test actor.
    const started = await inTestActor(db, async (trx) => {
      const now = await sql<{ now: string }>`select now()::text as now`.execute(trx);
      await trx.deleteFrom('application').where('application_no', '=', 'A-0003').execute();
      return now.rows[0]?.now ?? '';
    });

    const rows = await outbox('drive_a');
    expect(rows).toHaveLength(count + 1);
    const row = rows.at(-1);
    expect(row).toMatchObject({ application_id: 3, version: 2, processed_at: null });
    const payload = row?.payload ?? {};
    expect(Object.keys(payload).sort()).toEqual(PAYLOAD_KEYS);
    expect(payload).toEqual(payloadOf('A-0003', 3, 2, { candidate_id: null, deleted: true }));
    // changed_at is the time of the delete transaction, as UTC text.
    expect(String(payload.changed_at)).toMatch(/\+00:00$/);
    const same = await rowsOf('drive_a', (c) =>
      c.query<{ same: boolean }>('select $1::timestamptz = $2::timestamptz as same', [
        payload.changed_at,
        started,
      ]),
    );
    expect(same).toEqual([{ same: true }]);

    const changes = await changesAfter(from);
    expect(changes.map((c) => [c.table_name, c.operation])).toEqual([
      ['application', 'DELETE'],
      ['summary_outbox', 'INSERT'],
    ]);
    expect(changes[1]?.row_id).toBe(String(row?.id));
    // R1-42: the trigger records the person of a DELETE by a login other than prb_app. The
    // INSERT of the outbox row by that login has no actor.
    for (const change of changes) {
      expect(change).toMatchObject({
        txid: changes[0]?.txid,
        db_user: 'prb_migrator',
        request_id: null,
      });
    }
    expect(changes[0]).toMatchObject({ actor_id: 'test-actor', actor_role: 'system' });
    expect(changes[1]).toMatchObject({ actor_id: null, actor_role: null });
  });

  it('TC-R1-04-48 no trigger keeps a counter', async () => {
    await world.drives('drive_a', 'drive_b');
    const central = await triggersOf('prb_central');
    for (const table of ['candidate_summary', 'drive_statistic', 'drive_statistic_run']) {
      expect(namesOn(central, table), table).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);
    }
    for (const code of ['drive_a', 'drive_b']) {
      const triggers = await triggersOf(driveDb(code));
      expect(namesOn(triggers, 'application'), code).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
        'document_todo',
        'summary_outbox',
        'summary_outbox_delete',
        'summary_version',
      ]);
      // R1-14: the table application_draft has the audit triggers. R1-16 (P9) adds the lock of a
      // submitted draft; R1-23 (drive 0014) adds the 3 outbox triggers of the draft feed. None
      // keeps a counter.
      expect(namesOn(triggers, 'application_draft'), code).toEqual([
        'application_draft_lock',
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
        'draft_summary_outbox',
        'draft_summary_outbox_delete',
        'draft_summary_outbox_submit',
      ]);
      // R1-15: the table application_file has only the audit triggers.
      expect(namesOn(triggers, 'application_file'), code).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);
      // R1-68 (drive 0016): the table application_hold has the audit triggers and the guard of a
      // decided hold. None keeps a counter.
      expect(namesOn(triggers, 'application_hold'), code).toEqual([
        'application_hold_decided_once',
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);
      // R1-22 (drive 0018): the table application_edit has only the audit triggers.
      expect(namesOn(triggers, 'application_edit'), code).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);
      // R1-17: the tables application_document and application_message have the audit triggers
      // and the trigger document_todo, which deletes a todo row (item gate R2); the table
      // document_todo has only the audit triggers. No trigger keeps a counter.
      for (const table of ['application_document', 'application_message']) {
        expect(namesOn(triggers, table), `${code} ${table}`).toEqual([
          'audit_delete_guard',
          'audit_row',
          'audit_truncate',
          'document_todo',
        ]);
      }
      expect(namesOn(triggers, 'document_todo'), code).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);
      expect(namesOn(triggers, 'summary_outbox'), code).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);

      const tables = await rowsOf(code, (c) =>
        c.query<{ name: string }>(
          "select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by c.relname collate \"C\"",
        ),
      );
      expect(
        tables.map((t) => t.name),
        code,
      ).toEqual([
        'application',
        'application_document',
        'application_draft',
        'application_draft_pdf',
        'application_edit',
        'application_file',
        'application_hold',
        'application_message',
        'audit_change',
        'audit_copy',
        'audit_event',
        'document_todo',
        'drive_column',
        'schema_migration',
        'summary_outbox',
      ]);
      const extensions = await rowsOf(code, (c) =>
        c.query<{ extname: string }>('select extname from pg_extension order by extname'),
      );
      expect(
        extensions.map((e) => e.extname),
        code,
      ).toEqual(['plpgsql']);
    }
  });
});

// Waits until `count` sessions of prb_app on prb_drive_drive_a wait for a lock.
async function waitForLockWaiters(count: number): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const rows = await withAdmin(world, 'postgres', async (client) => {
      const result = await client.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where usename = 'prb_app' and datname = 'prb_drive_drive_a' and wait_event_type = 'Lock'",
      );
      return result.rows;
    });
    if ((rows[0]?.n ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`fewer than ${count} sessions wait for a lock`);
}
