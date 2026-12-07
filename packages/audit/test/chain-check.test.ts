// checkAuditChain (design 14.3): the check of the hash chain of one audit table. It reads the
// linked rows in seq order and compares each row with the row before it, then with the last seq
// of audit_chain_check, then looks for unlinked rows that are too old. The first problem is the
// result.
import {
  APP,
  CTX1,
  MIGRATOR,
  SQL_WRITER_1,
  driveDb,
  rejection,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  JsonNumber,
  auditHash,
  checkAuditChain,
  parseAuditLine,
  withAudit,
  type AuditContext,
  type AuditRow,
  type AuditTable,
  type ChainCheckOptions,
  type ChainCheckResult,
} from '../src/index.js';
import { readLinkedLines } from '../src/rows.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const ZERO_HASH = '0'.repeat(64);
const HEX64 = /^[0-9a-f]{64}$/;
const LINK_COLUMNS = ['seq', 'prev_hash', 'hash', 'linked_at'];
const TABLES = ['audit_event', 'audit_change'] as const;
// The context of the job that writes audit_chain_check (Task 11).
const CHECK_CTX: AuditContext = {
  actorId: 'audit-chain-check',
  actorRole: 'system',
  action: 'audit.chain_check',
  ip: null,
};

type Row = Record<string, unknown>;

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

// State A, and a Kysely of prb_app on drive_a.
async function fresh(): Promise<Kysely<unknown>> {
  await world.stateA();
  return world.appDb(DRIVE);
}

function check(
  table: AuditTable,
  more: Partial<ChainCheckOptions> = {},
): Promise<ChainCheckResult> {
  return checkAuditChain({ url: world.appUrl, database: DRIVE, table, ...more });
}

function ok(checkedRows: number, lastSeq: number | null): ChainCheckResult {
  return {
    status: 'ok',
    checkedRows,
    lastSeq,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
  };
}

function broken(fields: Partial<ChainCheckResult>): ChainCheckResult {
  return {
    status: 'broken',
    checkedRows: 0,
    lastSeq: null,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
    ...fields,
  };
}

function insertApp(applicationNo: string, name = 'Rahim Sk') {
  return async (trx: Transaction<unknown>): Promise<void> => {
    await sql`insert into application (application_no, name) values (${applicationNo}, ${name})`.execute(
      trx,
    );
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The text of an id, seq or txid of a parsed line.
function text(value: unknown): string {
  if (value instanceof JsonNumber) return value.source;
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  throw new Error('not a number');
}

function num(value: unknown): number {
  return Number(text(value));
}

// A timestamp text of a line as microseconds since 1970.
function micros(value: unknown): bigint {
  const parts = /^(.{19})(?:\.([0-9]{1,6}))?\+00:00$/.exec(String(value));
  if (parts?.[1] === undefined) throw new Error(`not a UTC timestamp: ${String(value)}`);
  return BigInt(Date.parse(`${parts[1]}Z`)) * 1000n + BigInt((parts[2] ?? '').padEnd(6, '0'));
}

function without(row: AuditRow, keys: readonly string[]): AuditRow {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
}

interface Head {
  maxId: number;
  maxSeq: number;
  lastHash: string;
  linked: number;
}

// max(id), max(seq), the hash of the row with the highest seq and the count of linked rows.
async function head(table: AuditTable, database = DRIVE): Promise<Head> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<Head>(
            'select coalesce(max(id), 0)::int as "maxId", coalesce(max(seq), 0)::int as "maxSeq", coalesce((select e.hash from audit_event e where e.seq is not null order by e.seq desc limit 1), $1) as "lastHash", count(seq)::int as linked from audit_event',
            [ZERO_HASH],
          )
        : await admin.query<Head>(
            'select coalesce(max(id), 0)::int as "maxId", coalesce(max(seq), 0)::int as "maxSeq", coalesce((select c.hash from audit_change c where c.seq is not null order by c.seq desc limit 1), $1) as "lastHash", count(seq)::int as linked from audit_change',
            [ZERO_HASH],
          );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  });
}

// Each row of the table as a parsed line (to_jsonb in time zone UTC), in id order.
async function rows(table: AuditTable, database = DRIVE): Promise<AuditRow[]> {
  return withAdmin(world, database, async (admin) => {
    await admin.query("set timezone to 'UTC'");
    const result =
      table === 'audit_event'
        ? await admin.query<{ line: string }>(
            'select to_jsonb(t)::text as line from audit_event t order by t.id',
          )
        : await admin.query<{ line: string }>(
            'select to_jsonb(t)::text as line from audit_change t order by t.id',
          );
    return result.rows.map((row) => parseAuditLine(row.line));
  });
}

function after(all: AuditRow[], maxId: number): AuditRow[] {
  return all.filter((row) => num(row.id) > maxId);
}

function bySeq(all: AuditRow[]): AuditRow[] {
  return all.filter((row) => row.seq !== null).sort((a, b) => num(a.seq) - num(b.seq));
}

// R1-04: an insert of an application and an update of a summary column also give a row of
// summary_outbox. The rows of application only.
function ofApplication(all: AuditRow[]): AuditRow[] {
  return all.filter((row) => row.table_name === 'application');
}

function newRow(row: AuditRow | undefined): Row {
  return (row?.new_row ?? {}) as Row;
}

// The seq values of the table are 1 to n with no gap, and each prev_hash is the hash before.
function expectWholeChain(all: AuditRow[]): void {
  const linked = bySeq(all);
  expect(
    linked.map((row) => num(row.seq)),
    'seq 1 to n',
  ).toEqual(linked.map((_, i) => i + 1));
  linked.forEach((row, i) => {
    expect(row.prev_hash, `prev_hash of seq ${String(i + 1)}`).toBe(
      i === 0 ? ZERO_HASH : linked[i - 1]?.hash,
    );
    expect(auditHash(row), `hash of seq ${String(i + 1)}`).toBe(row.hash);
  });
}

async function expectBothOk(database = DRIVE): Promise<void> {
  for (const table of TABLES) {
    const { linked, maxSeq } = await head(table, database);
    expect(
      await checkAuditChain({ url: world.appUrl, database, table }),
      `${database} ${table}`,
    ).toEqual(ok(linked, maxSeq === 0 ? null : maxSeq));
  }
}

// n audited changes (n withAudit inserts of application), then a link.
async function changes(drive: Kysely<unknown>, n: number): Promise<void> {
  for (let i = 1; i <= n; i += 1) {
    await withAudit(drive, CTX1, insertApp(`A-${String(i).padStart(4, '0')}`));
  }
  await world.link(DRIVE);
}

// An unlinked audit_change (or audit_event) row with recorded_at = the database time minus age,
// written with the guard off. Returns its id.
async function insertUnlinked(table: AuditTable, age: string): Promise<string> {
  return world.guardOff(DRIVE, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ id: string }>(
            "insert into audit_event (id, recorded_at, db_user, txid, actor_role, action) values (nextval('audit_event_id_seq'), now() - $1::interval, 'prb_app', 1, 'system', 'test.unlinked') returning id::text as id",
            [age],
          )
        : await admin.query<{ id: string }>(
            "insert into audit_change (id, recorded_at, db_user, txid, table_name, operation) values (nextval('audit_change_id_seq'), now() - $1::interval, 'prb_app', 1, 'application', 'INSERT') returning id::text as id",
            [age],
          );
    return result.rows[0]?.id ?? '';
  });
}

// As prb_migrator with `set role prb_owner`, runs the statements on drive_a.
async function asOwner(statements: readonly string[], database = DRIVE): Promise<void> {
  await withLogin(world, MIGRATOR, database, async (client) => {
    await client.query('set role prb_owner');
    for (const statement of statements) {
      switch (statement) {
        case 'disable application audit_row':
          await client.query('alter table application disable trigger audit_row');
          break;
        case 'enable application audit_row':
          await client.query('alter table application enable trigger audit_row');
          break;
        case 'disable audit_event audit_guard_row':
          await client.query('alter table audit_event disable trigger audit_guard_row');
          break;
        case 'enable audit_event audit_guard_row':
          await client.query('alter table audit_event enable trigger audit_guard_row');
          break;
        case 'disable audit_change audit_guard_row':
          await client.query('alter table audit_change disable trigger audit_guard_row');
          break;
        case 'enable audit_change audit_guard_row':
          await client.query('alter table audit_change enable trigger audit_guard_row');
          break;
        default:
          throw new Error(`unknown statement ${statement}`);
      }
    }
  });
}

// Inserts audit_chain_check rows on the central database as prb_app, in withAudit.
async function chainCheckRows(
  entries: readonly { database: string; table: AuditTable; lastSeq: number }[],
): Promise<void> {
  const central = world.appDb(CENTRAL, 1);
  for (const entry of entries) {
    await withAudit(central, CHECK_CTX, async (trx) => {
      await sql`insert into audit_chain_check (database_name, table_name, status, checked_rows, last_seq) values (${entry.database}, ${entry.table}, ${'ok'}, ${entry.lastSeq}, ${entry.lastSeq})`.execute(
        trx,
      );
    });
  }
}

// The number of server sessions of prb_app. Waits up to 3 s for the value 0.
async function appSessions(): Promise<number> {
  let count = -1;
  for (let i = 0; i < 30; i += 1) {
    count = await withAdmin(world, 'postgres', async (admin) => {
      const result = await admin.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where usename = 'prb_app'",
      );
      return result.rows[0]?.n ?? -1;
    });
    if (count === 0) return 0;
    await sleep(100);
  }
  return count;
}

describe('checkAuditChain: the test cases', () => {
  it('TC-R1-03-90 direct update is audited', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    await world.sqlWriter1();
    const start = await head('audit_change');
    const id = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ id: number }>(
        "select id::int as id from application where application_no = 'A-0001'",
      );
      return result.rows[0]?.id;
    });

    const updated = await withLogin(world, SQL_WRITER_1, DRIVE, (client) =>
      client.query("update application set payment_state = 'paid' where application_no = 'A-0001'"),
    );
    expect(updated.rowCount).toBe(1);

    const all = after(await rows('audit_change'), start.maxId);
    // R1-04: the outbox trigger writes a row of summary_outbox in the same transaction.
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({
      table_name: 'summary_outbox',
      operation: 'INSERT',
      db_user: 'sql_writer_1',
    });
    const added = ofApplication(all);
    expect(added).toHaveLength(1);
    const row = added[0] ?? {};
    expect(row).toMatchObject({
      table_name: 'application',
      operation: 'UPDATE',
      db_user: 'sql_writer_1',
      actor_id: null,
      actor_role: null,
    });
    expect(text((row.row_key as Row).id)).toBe(String(id));
    expect(Object.keys(row.row_key as Row)).toEqual(['id']);
    expect((row.old_row as Row).payment_state).toBeNull();
    expect((row.new_row as Row).payment_state).toBe('paid');

    await world.link(DRIVE);
    expect((await check('audit_change')).status).toBe('ok');
    expect((await check('audit_event')).status).toBe('ok');
  });

  it('TC-R1-03-91 deleted audit row fails chain check', async () => {
    const drive = await fresh();
    await changes(drive, 5);
    const linked = bySeq(await rows('audit_change'));
    expect(linked.length).toBeGreaterThanOrEqual(5);
    expect(await check('audit_change')).toEqual(ok(linked.length, linked.length));

    await world.guardOff(DRIVE, (admin) => admin.query('delete from audit_change where seq = 3'));
    expect(await check('audit_change')).toMatchObject({
      status: 'broken',
      firstBrokenSeq: 3,
      reason: 'missing_row',
    });
  });

  it('TC-R1-03-91 deleted audit row fails chain check (the owner turns the guard off with DDL)', async () => {
    const drive = await fresh();
    await changes(drive, 5);
    expect((await check('audit_change')).status).toBe('ok');

    await withLogin(world, MIGRATOR, DRIVE, async (client) => {
      await client.query('set role prb_owner');
      await client.query('alter table audit_change disable trigger audit_guard_row');
      await client.query('alter table audit_change disable trigger audit_guard_stmt');
      await client.query('grant delete on audit_change to prb_owner');
      const deleted = await client.query('delete from audit_change where seq = 3');
      expect(deleted.rowCount).toBe(1);
      await client.query('alter table audit_change enable trigger audit_guard_row');
      await client.query('alter table audit_change enable trigger audit_guard_stmt');
    });
    expect(await check('audit_change')).toMatchObject({
      status: 'broken',
      firstBrokenSeq: 3,
      reason: 'missing_row',
    });
  });

  it('TC-R1-03-20 a forged insert is linked at the end of the chain', async () => {
    await fresh();
    const { maxId: i, maxSeq: n, lastHash: h } = await head('audit_event');
    const id = await withLogin(world, APP, DRIVE, async (app) => {
      const inserted = await app.query<{ id: string }>(
        "insert into audit_event (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, actor_role, action) values (1, 1, repeat('f', 64), repeat('a', 64), '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z', 'sql_user_1', 'system', 'test.forged') returning id::text as id",
      );
      expect(inserted.rowCount).toBe(1);
      return inserted.rows[0]?.id ?? '';
    });
    expect(Number(id)).toBeGreaterThan(i);

    await world.link(DRIVE);
    const all = await rows('audit_event');
    const row = all.find((r) => text(r.id) === id) ?? {};
    expect(num(row.seq)).toBe(n + 1);
    expect(all.filter((r) => r.seq !== null && num(r.seq) === 1)).toHaveLength(1);
    expect(row.prev_hash).toBe(h);
    expect(row.hash).toMatch(HEX64);
    expect(row.hash).toBe(auditHash(row));
    expect(row.db_user).toBe('prb_app');
    const age = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ age: number }>(
        'select extract(epoch from (now() - linked_at))::float8 as age from audit_event where id = $1::bigint',
        [id],
      );
      return result.rows[0]?.age ?? -1;
    });
    expect(Math.abs(age)).toBeLessThan(5);
    expect(await check('audit_event')).toEqual(ok(n + 1, n + 1));
  });

  it('TC-R1-03-33 Bengali names and English names with spaces are stored exactly', async () => {
    const drive = await fresh();
    const start = { event: await head('audit_event'), change: await head('audit_change') };
    const names = ['রহিম শেখ', 'শেখ রহমান', 'Sk.  Rahaman ', 'Shaikh Rahman'];
    const father = 'করিম শেখ';
    await withAudit(drive, { ...CTX1, reason: 'ভুল সংশোধন', reasonRequired: true }, async (trx) => {
      await sql`insert into application (application_no, name, extra_fields) values (${'A-0001'}, ${names[0] ?? ''}, ${JSON.stringify({ father_name: father })}::jsonb)`.execute(
        trx,
      );
      for (const [i, name] of names.slice(1).entries()) {
        await insertApp(`A-000${String(i + 2)}`, name)(trx);
      }
    });

    const added = ofApplication(after(await rows('audit_change'), start.change.maxId));
    expect(added).toHaveLength(4);
    const codePoints = (value: unknown): number[] =>
      Array.from(String(value)).map((c) => c.codePointAt(0) ?? -1);
    added.forEach((row, i) => {
      expect(codePoints(newRow(row).name), `row ${String(i)}`).toEqual(codePoints(names[i]));
      expect(newRow(row).name).toBe(names[i]);
    });
    expect((newRow(added[0]).extra_fields as Row).father_name).toBe(father);
    const events = after(await rows('audit_event'), start.event.maxId);
    expect(events.map((row) => row.reason)).toEqual(['ভুল সংশোধন']);

    await world.link(DRIVE);
    await expectBothOk();
  });

  it('TC-R1-03-34 2 requests at the same time on a shared row', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const start = await head('audit_change');
    const pools = [world.appDb(DRIVE, 1), world.appDb(DRIVE, 1)];
    const setState = (state: string) => async (trx: Transaction<unknown>) => {
      await sql`update application set payment_state = ${state} where application_no = ${'A-0001'}`.execute(
        trx,
      );
    };
    const results = await Promise.allSettled([
      withAudit(pools[0] ?? drive, CTX1, setState('paid')),
      withAudit(pools[1] ?? drive, CTX1, setState('failed')),
    ]);
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    await world.link(DRIVE);

    const added = ofApplication(bySeq(after(await rows('audit_change'), start.maxId)));
    expect(added).toHaveLength(2);
    const [earlier, later] = added;
    expect(later?.operation).toBe('UPDATE');
    expect((later?.old_row as Row).payment_state).toBe(newRow(earlier).payment_state);
    const value = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ state: string }>(
        "select payment_state as state from application where application_no = 'A-0001'",
      );
      return result.rows[0]?.state;
    });
    expect(['paid', 'failed']).toContain(value);
    expect(newRow(later).payment_state).toBe(value);
    expect((await check('audit_change')).status).toBe('ok');
  });

  it('TC-R1-03-49 a retry and a double submit with the same request ID', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const start = await head('audit_event');
    const startChange = await head('audit_change');
    const update = async (trx: Transaction<unknown>): Promise<void> => {
      await sql`update application set payment_state = ${'paid'} where application_no = ${'A-0001'}`.execute(
        trx,
      );
    };
    const failed = await rejection(
      withAudit(drive, CTX1, async (trx) => {
        await update(trx);
        throw new Error('test network error');
      }),
    );
    expect((failed as Error).message).toBe('test network error');
    expect(after(await rows('audit_event'), start.maxId)).toEqual([]);
    expect(after(await rows('audit_change'), startChange.maxId)).toEqual([]);

    await withAudit(drive, CTX1, update);
    await withAudit(drive, CTX1, update);
    const added = after(await rows('audit_event'), start.maxId);
    expect(added.map((row) => row.request_id)).toEqual(['req-0001', 'req-0001']);
    expect(new Set(added.map((row) => text(row.txid))).size).toBe(2);

    await world.link(DRIVE);
    await expectBothOk();
  });

  it('TC-R1-03-53 the check does not depend on the settings of the session', async () => {
    await fresh();
    const pool = new pg.Pool({
      connectionString: world.urlFor(APP.user, APP.password, DRIVE),
      options: '-c TimeZone=Asia/Kolkata -c DateStyle=SQL,DMY -c extra_float_digits=0',
      max: 1,
    });
    pool.on('error', () => undefined);
    const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
    try {
      const settings = await sql<{
        zone: string;
        style: string;
        digits: string;
      }>`select current_setting('TimeZone') as zone, current_setting('DateStyle') as style, current_setting('extra_float_digits') as digits`.execute(
        db,
      );
      expect(settings.rows).toEqual([{ zone: 'Asia/Kolkata', style: 'SQL, DMY', digits: '0' }]);
      await withAudit(db, CTX1, async (trx) => {
        await sql`insert into application (application_no, name, fee) values (${'A-0020'}, ${'Rahim Sk'}, ${'100.50'})`.execute(
          trx,
        );
      });
    } finally {
      await db.destroy();
    }
    await withAdmin(world, DRIVE, (admin) =>
      admin.query(
        "insert into application (id, application_no, name) overriding system value values (9007199254740993, 'A-0021', 'Rahim Sk')",
      ),
    );
    await world.link(DRIVE);
    await expectBothOk();

    const lines = await readLinkedLines(world.appDb(DRIVE), 'audit_change', 0, 1000);
    const linked = lines.map(parseAuditLine);
    const a20 = linked.find((row) => newRow(row).application_no === 'A-0020');
    const a21 = linked.find((row) => newRow(row).application_no === 'A-0021');
    expect((newRow(a20).fee as JsonNumber).source).toBe('100.50');
    expect((newRow(a21).id as JsonNumber).source).toBe('9007199254740993');
    for (const row of [a20, a21]) expect(auditHash(row ?? {})).toBe(row?.hash);
  });

  it('TC-R1-03-54 1000 requests at the same time and a link each 200 ms give a whole chain', async () => {
    await fresh();
    const start = { event: await head('audit_event'), change: await head('audit_change') };
    const pools = Array.from({ length: 20 }, () => world.appDb(DRIVE, 1));
    const errors: unknown[] = [];
    const state = { done: false };
    const linker = (async () => {
      while (!state.done) {
        try {
          await world.link(DRIVE);
        } catch (error) {
          errors.push(error);
        }
        await sleep(200);
      }
    })();
    await Promise.all(
      pools.map(async (pool, p) => {
        for (let i = 0; i < 50; i += 1) {
          try {
            await withAudit(pool, CTX1, insertApp(`B-${String(p)}-${String(i)}`));
          } catch (error) {
            errors.push(error);
          }
        }
      }),
    );
    state.done = true;
    await linker;
    await world.link(DRIVE);
    expect(errors).toEqual([]);

    for (const table of TABLES) {
      const all = await rows(table);
      const mark = table === 'audit_event' ? start.event : start.change;
      const added = after(all, mark.maxId);
      // R1-04: each insert of an application gives 2 audit_change rows (application and
      // summary_outbox), and both are in the chain.
      const count = table === 'audit_event' ? 1000 : 2000;
      expect(added, table).toHaveLength(count);
      expect(
        all.filter((row) => row.seq === null),
        table,
      ).toEqual([]);
      expect(
        added.map((row) => num(row.seq)).sort((a, b) => a - b),
        table,
      ).toEqual(Array.from({ length: count }, (_, i) => mark.maxSeq + 1 + i));
      expect(new Set(all.map((row) => row.prev_hash)).size, table).toBe(all.length);
      expectWholeChain(all);
    }
    await expectBothOk();
  }, 180_000);

  it('TC-R1-03-55 a rolled back request leaves a gap in id, not in seq', async () => {
    await fresh();
    const { maxId: i, maxSeq: n, lastHash: h } = await head('audit_change');
    const [poolA, poolB] = [world.appDb(DRIVE, 1), world.appDb(DRIVE, 1)];
    let inserted = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    const ended = { a: 0, b: 0 };
    const a = rejection(
      withAudit(poolA, CTX1, async (trx) => {
        await insertApp('A-0030')(trx);
        inserted();
        await sleep(1000);
        throw new Error('test rollback');
      }),
    ).then((error) => {
      ended.a = performance.now();
      return error;
    });
    await started;
    await sleep(100);
    await withAudit(poolB, CTX1, insertApp('A-0031'));
    ended.b = performance.now();
    expect(((await a) as Error).message).toBe('test rollback');
    expect(ended.b).toBeLessThan(ended.a);

    const all = await rows('audit_change');
    expect(all.filter((row) => newRow(row).application_no === 'A-0030')).toEqual([]);
    const count = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ n: number }>(
        "select count(*)::int as n from application where application_no = 'A-0030'",
      );
      return result.rows[0]?.n;
    });
    expect(count).toBe(0);
    const b = all.find((row) => newRow(row).application_no === 'A-0031') ?? {};
    expect(num(b.id)).toBeGreaterThanOrEqual(i + 2);

    await world.link(DRIVE);
    const linked = (await rows('audit_change')).find((row) => text(row.id) === text(b.id)) ?? {};
    expect(num(linked.seq)).toBe(n + 1);
    expect(linked.prev_hash).toBe(h);
    expect((await check('audit_change')).status).toBe('ok');
  });

  it('TC-R1-03-100 an inserted row is unlinked until the link; the check does not count it', async () => {
    const drive = await fresh();
    const start = {
      audit_event: await head('audit_event'),
      audit_change: await head('audit_change'),
    };
    await withAudit(drive, CTX1, insertApp('A-0050'));

    const before: Record<string, AuditRow> = {};
    let outbox: AuditRow = {};
    for (const table of TABLES) {
      const added = after(await rows(table), start[table].maxId);
      // R1-04: the insert of an application gives 2 audit_change rows: application, then
      // summary_outbox.
      expect(added, table).toHaveLength(table === 'audit_event' ? 1 : 2);
      if (table === 'audit_change') {
        expect(added.map((r) => r.table_name)).toEqual(['application', 'summary_outbox']);
        outbox = added[1] ?? {};
        expect(outbox).toMatchObject({ seq: null, prev_hash: null, hash: null, linked_at: null });
      }
      const row = added[0] ?? {};
      expect(num(row.id), table).toBeGreaterThan(start[table].maxId);
      expect(row, table).toMatchObject({ seq: null, prev_hash: null, hash: null, linked_at: null });
      before[table] = row;
      expect(await check(table), table).toEqual(
        ok(start[table].linked, start[table].maxSeq === 0 ? null : start[table].maxSeq),
      );
    }

    await world.link(DRIVE);
    for (const table of TABLES) {
      const old = before[table] ?? {};
      const row = (await rows(table)).find((r) => text(r.id) === text(old.id)) ?? {};
      expect(num(row.seq), table).toBe(start[table].maxSeq + 1);
      expect(row.prev_hash, table).toBe(start[table].lastHash);
      expect(row.hash, table).toBe(auditHash(row));
      expect(micros(row.linked_at), table).toBeGreaterThanOrEqual(micros(row.recorded_at));
      expect(without(row, LINK_COLUMNS), table).toEqual(without(old, LINK_COLUMNS));
    }
    const linkedOutbox =
      (await rows('audit_change')).find((r) => text(r.id) === text(outbox.id)) ?? {};
    expect(num(linkedOutbox.seq)).toBe(start.audit_change.maxSeq + 2);
  });

  it('TC-R1-03-101 the link takes the id order; a second run changes nothing', async () => {
    await fresh();
    const { maxSeq: n } = await head('audit_change');
    const [poolA, poolB] = [world.appDb(DRIVE, 1), world.appDb(DRIVE, 1)];
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    const a = withAudit(poolA, CTX1, async (trx) => {
      await insertApp('A-0061')(trx);
      inserted();
      await gate;
    });
    await started;
    await withAudit(poolB, CTX1, insertApp('A-0062'));
    release();
    await a;

    const linked = await withLogin(world, APP, DRIVE, async (app) => {
      const result = await app.query<{ n: number }>("select audit_link('audit_change')::int as n");
      return result.rows[0]?.n;
    });
    // R1-04: each insert of an application gives 2 audit_change rows (application and
    // summary_outbox), and both are in the chain.
    expect(linked).toBe(4);
    const all = await rows('audit_change');
    const rowA = all.find((row) => newRow(row).application_no === 'A-0061') ?? {};
    const rowB = all.find((row) => newRow(row).application_no === 'A-0062') ?? {};
    expect(num(rowA.id)).toBeLessThan(num(rowB.id));
    expect(num(rowA.seq)).toBe(n + 1);
    expect(num(rowB.seq)).toBe(n + 3);
    expect(rowA.linked_at).toBe(rowB.linked_at);

    await world.link(DRIVE);
    const recorded = {
      audit_event: await rows('audit_event'),
      audit_change: await rows('audit_change'),
    };
    expect(await world.link(DRIVE)).toEqual({ audit_event: 0, audit_change: 0 });
    expect(await rows('audit_event')).toEqual(recorded.audit_event);
    expect(await rows('audit_change')).toEqual(recorded.audit_change);
    await expectBothOk();
  });

  it('TC-R1-03-102 two link calls at the same time', async () => {
    const drive = await fresh();
    const { maxId, maxSeq: n } = await head('audit_change');
    await withAudit(drive, CTX1, async (trx) => {
      await sql`insert into application (application_no, name) select 'G-' || g, 'Rahim Sk' from generate_series(1, 1000) g`.execute(
        trx,
      );
    });
    // R1-04: each insert of an application gives 2 audit_change rows (application and
    // summary_outbox), and both are in the chain.
    expect(after(await rows('audit_change'), maxId)).toHaveLength(2000);

    const clients = [
      await world.as(APP.user, APP.password, DRIVE),
      await world.as(APP.user, APP.password, DRIVE),
    ];
    let counts: number[];
    try {
      counts = await Promise.all(
        clients.map(async (client) => {
          const result = await client.query<{ n: number }>(
            "select audit_link('audit_change')::int as n",
          );
          return result.rows[0]?.n ?? -1;
        }),
      );
    } finally {
      await Promise.all(clients.map((client) => client.end()));
    }
    expect(counts.reduce((a, b) => a + b, 0)).toBe(2000);

    const all = await rows('audit_change');
    expect(all.filter((row) => row.seq === null)).toEqual([]);
    expect(
      after(all, maxId)
        .map((row) => num(row.seq))
        .sort((a, b) => a - b),
    ).toEqual(Array.from({ length: 2000 }, (_, i) => n + 1 + i));
    expectWholeChain(all);
    expect((await check('audit_change')).status).toBe('ok');
  });

  it('TC-R1-03-104 a row of a late commit is linked in a later run, never skipped', async () => {
    await fresh();
    const { maxSeq: n } = await head('audit_change');
    const [poolA, poolB] = [world.appDb(DRIVE, 1), world.appDb(DRIVE, 1)];
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    const a = withAudit(poolA, CTX1, async (trx) => {
      await insertApp('A-0040')(trx);
      inserted();
      await gate;
    });
    await started;
    await withAudit(poolB, CTX1, insertApp('A-0041'));

    await world.link(DRIVE);
    let all = await rows('audit_change');
    const rowB = all.find((row) => newRow(row).application_no === 'A-0041') ?? {};
    expect(num(rowB.seq)).toBe(n + 1);
    expect(all.filter((row) => newRow(row).application_no === 'A-0040')).toEqual([]);

    release();
    await a;
    all = await rows('audit_change');
    const unlinked = all.find((row) => newRow(row).application_no === 'A-0040') ?? {};
    expect(unlinked.seq).toBeNull();
    expect(num(unlinked.id)).toBeLessThan(num(rowB.id));

    await world.link(DRIVE);
    all = await rows('audit_change');
    const rowA = all.find((row) => newRow(row).application_no === 'A-0040') ?? {};
    // R1-04: the row with seq n + 2 is the summary_outbox row of A-0041 (each insert of an
    // application gives 2 audit_change rows, and both are in the chain).
    const outboxB = all.find((row) => row.seq !== null && num(row.seq) === n + 2) ?? {};
    expect(outboxB.table_name).toBe('summary_outbox');
    expect(text(outboxB.txid)).toBe(text(rowB.txid));
    expect(num(rowA.seq)).toBe(n + 3);
    expect(rowA.prev_hash).toBe(outboxB.hash);
    expect(all.filter((row) => row.seq === null)).toEqual([]);
    expectWholeChain(all);
    expect((await check('audit_change')).status).toBe('ok');
  });

  it('TC-R1-03-114 audit_link runs only in a read committed transaction; then the check is ok', async () => {
    const drive = await fresh();
    const { maxId, maxSeq: n } = await head('audit_change');
    await withAudit(drive, CTX1, insertApp('A-0001'));
    await withAudit(drive, CTX1, insertApp('A-0002'));
    const before = {
      audit_event: await rows('audit_event'),
      audit_change: await rows('audit_change'),
    };
    // R1-04: each insert of an application gives 2 audit_change rows (application and
    // summary_outbox), and both are in the chain.
    expect(after(before.audit_change, maxId).map((row) => row.seq)).toEqual([
      null,
      null,
      null,
      null,
    ]);

    await withLogin(world, APP, DRIVE, async (app) => {
      for (const level of ['repeatable read', 'serializable'] as const) {
        if (level === 'repeatable read') await app.query('begin isolation level repeatable read');
        else await app.query('begin isolation level serializable');
        const error = (await rejection(app.query("select audit_link('audit_change')"))) as {
          code?: string;
          message?: string;
        };
        await app.query('rollback');
        expect({ code: error.code, message: error.message }, level).toEqual({
          code: '25001',
          message: 'audit_link_needs_read_committed',
        });
      }
    });
    expect(await rows('audit_event')).toEqual(before.audit_event);
    expect(await rows('audit_change')).toEqual(before.audit_change);

    const linked = await withLogin(world, APP, DRIVE, async (app) => {
      await app.query('begin');
      const result = await app.query<{ n: number }>("select audit_link('audit_change')::int as n");
      await app.query('commit');
      return result.rows[0]?.n;
    });
    expect(linked).toBe(4);
    expect(after(await rows('audit_change'), maxId).map((row) => num(row.seq))).toEqual([
      n + 1,
      n + 2,
      n + 3,
      n + 4,
    ]);
    expect(await check('audit_change')).toEqual(ok(n + 4, n + 4));
  });
});

describe('checkAuditChain: each step', () => {
  it('TC-R1-03-91 (step 1) a disabled data trigger breaks the audit_change check only', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    await asOwner(['disable application audit_row']);
    try {
      expect(await check('audit_change')).toEqual(
        broken({ reason: 'trigger_missing', triggerTable: 'application' }),
      );
      const { linked, maxSeq } = await head('audit_event');
      expect(await check('audit_event')).toEqual(ok(linked, maxSeq));
    } finally {
      await asOwner(['enable application audit_row']);
    }
    await expectBothOk();
  });

  it('TC-R1-03-91 (step 1) a disabled guard trigger of audit_event breaks the audit_event check only', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    await asOwner(['disable audit_event audit_guard_row']);
    try {
      expect(await check('audit_event')).toEqual(
        broken({ reason: 'trigger_missing', triggerTable: 'audit_event' }),
      );
      const { linked, maxSeq } = await head('audit_change');
      expect(await check('audit_change')).toEqual(ok(linked, maxSeq));
    } finally {
      await asOwner(['enable audit_event audit_guard_row']);
    }
    await expectBothOk();
  });

  it('TC-R1-03-91 (step 1) a disabled guard trigger of audit_change breaks the audit_change check only', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    await asOwner(['disable audit_change audit_guard_row']);
    try {
      expect(await check('audit_change')).toEqual(
        broken({ reason: 'trigger_missing', triggerTable: 'audit_change' }),
      );
      const { linked, maxSeq } = await head('audit_event');
      expect(await check('audit_event')).toEqual(ok(linked, maxSeq));
    } finally {
      await asOwner(['enable audit_change audit_guard_row']);
    }
    await expectBothOk();
  });

  it('TC-R1-03-91 (step 1) a dropped trigger of the central database breaks the central audit_change check', async () => {
    await fresh();
    await expectBothOk(CENTRAL);
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query('drop trigger audit_row on drive_database'),
    );
    expect(
      await checkAuditChain({ url: world.appUrl, database: CENTRAL, table: 'audit_change' }),
    ).toEqual(broken({ reason: 'trigger_missing', triggerTable: 'drive_database' }));
    expect(
      (await checkAuditChain({ url: world.appUrl, database: CENTRAL, table: 'audit_event' }))
        .status,
    ).toBe('ok');
  });

  it('TC-R1-03-91 (step 2) a changed row gives hash_mismatch at its seq', async () => {
    const drive = await fresh();
    await changes(drive, 5);
    await world.guardOff(DRIVE, (admin) =>
      admin.query("update audit_change set reason = 'changed' where seq = 4"),
    );
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'hash_mismatch', firstBrokenSeq: 4, checkedRows: 3, lastSeq: 3 }),
    );
    expect((await check('audit_event')).status).toBe('ok');
  });

  it('TC-R1-03-91 (step 2) a changed audit_event row gives hash_mismatch at its seq', async () => {
    const drive = await fresh();
    await changes(drive, 3);
    await world.guardOff(DRIVE, (admin) =>
      admin.query("update audit_event set action = 'changed' where seq = 2"),
    );
    expect(await check('audit_event')).toEqual(
      broken({ reason: 'hash_mismatch', firstBrokenSeq: 2, checkedRows: 1, lastSeq: 1 }),
    );
    expect((await check('audit_change')).status).toBe('ok');
  });

  // A later migration file can add a column to an audit table; it is not a hash column. A column
  // named operation of audit_event must not make the check hash the rows as audit_change rows.
  it('TC-R1-03-52 (explicit table) a later column operation of audit_event does not change the check', async () => {
    const drive = await fresh();
    await changes(drive, 3);
    await withAdmin(world, DRIVE, (admin) =>
      admin.query('alter table audit_event add column operation text'),
    );
    // 2 more audited changes (new application numbers), linked after the new column.
    for (const no of ['B-0001', 'B-0002']) await withAudit(drive, CTX1, insertApp(no));
    await world.link(DRIVE);

    expect(await check('audit_event')).toEqual(ok(5, 5));
    expect((await check('audit_change')).status).toBe('ok');
  });

  it('TC-R1-03-91 (step 2) a wrong prev_hash with a correct own hash gives prev_hash_mismatch', async () => {
    const drive = await fresh();
    await changes(drive, 5);
    await world.guardOff(DRIVE, async (admin) => {
      await admin.query("set timezone to 'UTC'");
      await admin.query("update audit_change set prev_hash = repeat('f', 64) where seq = 4");
      const line = await admin.query<{ line: string }>(
        'select to_jsonb(t)::text as line from audit_change t where seq = 4',
      );
      const row = parseAuditLine(line.rows[0]?.line ?? '');
      await admin.query('update audit_change set hash = $1 where seq = 4', [auditHash(row)]);
    });
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'prev_hash_mismatch', firstBrokenSeq: 4, checkedRows: 3, lastSeq: 3 }),
    );
  });

  it('TC-R1-03-91 (step 2) a wrong first prev_hash gives prev_hash_mismatch at seq 1', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    await world.guardOff(DRIVE, async (admin) => {
      await admin.query("set timezone to 'UTC'");
      await admin.query("update audit_change set prev_hash = repeat('1', 64) where seq = 1");
      const line = await admin.query<{ line: string }>(
        'select to_jsonb(t)::text as line from audit_change t where seq = 1',
      );
      const row = parseAuditLine(line.rows[0]?.line ?? '');
      await admin.query('update audit_change set hash = $1 where seq = 1', [auditHash(row)]);
    });
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'prev_hash_mismatch', firstBrokenSeq: 1 }),
    );
  });

  it('TC-R1-03-91 (step 2) a deleted first row gives missing_row at seq 1', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    await world.guardOff(DRIVE, (admin) => admin.query('delete from audit_change where seq = 1'));
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'missing_row', firstBrokenSeq: 1 }),
    );
  });

  it('TC-R1-03-91 (step 2) a linked row with a seq below the safe integers gives missing_row at seq 1', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    for (const seq of ['-9223372036854775808', '-9007199254740992']) {
      await world.guardOff(DRIVE, (admin) =>
        admin.query(
          "insert into audit_change (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, table_name, operation) values (nextval('audit_change_id_seq'), $1::bigint, repeat('0', 64), repeat('0', 64), now(), now(), 'prb_app', 1, 'application', 'INSERT')",
          [seq],
        ),
      );
      expect(await check('audit_change'), seq).toEqual(
        broken({ reason: 'missing_row', firstBrokenSeq: 1 }),
      );
      await world.guardOff(DRIVE, (admin) =>
        admin.query('delete from audit_change where seq = $1::bigint', [seq]),
      );
      expect((await check('audit_change')).status, seq).toBe('ok');
    }
  });

  it('TC-R1-03-91 (step 2) a new_row of depth 5000 is checked; its hash is auditHash of its line', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    await world.sqlWriter1();
    const start = await head('audit_change');
    const depth = 5000;
    const deep = '{"a": '.repeat(depth) + '{}' + '}'.repeat(depth);
    const updated = await withLogin(world, SQL_WRITER_1, DRIVE, (client) =>
      client.query(
        "update application set extra_fields = $1::jsonb where application_no = 'A-0001'",
        [deep],
      ),
    );
    expect(updated.rowCount).toBe(1);
    await withAudit(drive, CTX1, insertApp('A-0003'));
    await world.link(DRIVE);

    const lines = await readLinkedLines(world.appDb(DRIVE), 'audit_change', start.maxSeq, 10);
    // The update of extra_fields, then the insert of A-0003. R1-04: the insert also gives the row
    // of summary_outbox, in the chain.
    expect(lines).toHaveLength(3);
    const row = parseAuditLine(lines[0] ?? '');
    expect(row.db_user).toBe('sql_writer_1');
    expect(auditHash(row)).toBe(row.hash);
    const { linked, maxSeq } = await head('audit_change');
    expect(await check('audit_change')).toEqual(ok(linked, maxSeq));
  });

  it('TC-R1-03-91 (step 2) a row with seq 0 before the chain gives missing_row at seq 1', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    await world.guardOff(DRIVE, (admin) =>
      admin.query(
        "insert into audit_change (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, table_name, operation) values (nextval('audit_change_id_seq'), 0, repeat('0', 64), repeat('0', 64), now(), now(), 'prb_app', 1, 'application', 'INSERT')",
      ),
    );
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'missing_row', firstBrokenSeq: 1 }),
    );
  });

  it('TC-R1-03-91 (step 2) a recorded_at that auditHash refuses gives hash_mismatch, not an error', async () => {
    const drive = await fresh();
    await changes(drive, 3);
    await world.guardOff(DRIVE, (admin) =>
      admin.query("update audit_change set recorded_at = 'infinity' where seq = 3"),
    );
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'hash_mismatch', firstBrokenSeq: 3, checkedRows: 2, lastSeq: 2 }),
    );
  });

  it('TC-R1-03-91 (step 2) the chain is read in pages of 1000 rows', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, async (trx) => {
      await sql`insert into application (application_no, name) select 'P-' || g, 'Rahim Sk' from generate_series(1, 2100) g`.execute(
        trx,
      );
    });
    await world.link(DRIVE);
    const { linked, maxSeq } = await head('audit_change');
    expect(linked).toBeGreaterThan(2000);
    expect(await check('audit_change')).toEqual(ok(linked, maxSeq));
    // A row of the third page.
    await world.guardOff(DRIVE, (admin) =>
      admin.query('delete from audit_change where seq = 2050'),
    );
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'missing_row', firstBrokenSeq: 2050, checkedRows: 2049, lastSeq: 2049 }),
    );
  });

  it('TC-R1-03-91 (step 3) a last seq of audit_chain_check above the last read seq gives missing_row', async () => {
    const drive = await fresh();
    await changes(drive, 3);
    const { linked, maxSeq } = await head('audit_change');
    await chainCheckRows([{ database: DRIVE, table: 'audit_change', lastSeq: maxSeq + 5 }]);
    expect(await check('audit_change')).toEqual(
      broken({
        reason: 'missing_row',
        firstBrokenSeq: maxSeq + 1,
        checkedRows: linked,
        lastSeq: maxSeq,
      }),
    );
  });

  it('TC-R1-03-91 (step 3) the check takes the highest last seq, not the newest row', async () => {
    const drive = await fresh();
    await changes(drive, 3);
    const { linked, maxSeq } = await head('audit_change');
    await chainCheckRows([
      { database: DRIVE, table: 'audit_change', lastSeq: maxSeq + 2 },
      { database: DRIVE, table: 'audit_change', lastSeq: maxSeq - 1 },
    ]);
    expect(await check('audit_change')).toEqual(
      broken({
        reason: 'missing_row',
        firstBrokenSeq: maxSeq + 1,
        checkedRows: linked,
        lastSeq: maxSeq,
      }),
    );
  });

  it('TC-R1-03-91 (step 3) the rows of other databases and tables do not count; an equal last seq is ok', async () => {
    const drive = await fresh();
    await changes(drive, 3);
    const change = await head('audit_change');
    const event = await head('audit_event');
    await chainCheckRows([
      { database: DRIVE, table: 'audit_change', lastSeq: change.maxSeq },
      { database: DRIVE, table: 'audit_event', lastSeq: change.maxSeq + event.maxSeq + 100 },
      { database: driveDb('drive_b'), table: 'audit_change', lastSeq: change.maxSeq + 100 },
      { database: CENTRAL, table: 'audit_change', lastSeq: change.maxSeq + 100 },
    ]);
    expect(await check('audit_change')).toEqual(ok(change.linked, change.maxSeq));
    expect(await check('audit_event')).toEqual(
      broken({
        reason: 'missing_row',
        firstBrokenSeq: event.maxSeq + 1,
        checkedRows: event.linked,
        lastSeq: event.maxSeq,
      }),
    );
  });

  it('TC-R1-03-91 (step 3) a table with no linked row and a last seq gives missing_row at seq 1', async () => {
    const drive = await fresh();
    await changes(drive, 1);
    await world.guardOff(DRIVE, (admin) => admin.query('truncate audit_change'));
    expect(await check('audit_change')).toEqual(ok(0, null));
    await chainCheckRows([{ database: DRIVE, table: 'audit_change', lastSeq: 3 }]);
    expect(await check('audit_change')).toEqual(
      broken({ reason: 'missing_row', firstBrokenSeq: 1 }),
    );
  });

  it('TC-R1-03-91 (step 4) an unlinked row older than the limit gives unlinked_row_too_old', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    const { linked, maxSeq } = await head('audit_change');
    const id = await insertUnlinked('audit_change', '2 hours');
    expect(await check('audit_change')).toEqual(
      broken({
        reason: 'unlinked_row_too_old',
        oldestUnlinkedId: id,
        checkedRows: linked,
        lastSeq: maxSeq,
      }),
    );
    expect(await check('audit_change', { unlinkedMaxAgeMinutes: 180 })).toEqual(ok(linked, maxSeq));
    expect((await check('audit_event')).status).toBe('ok');
  });

  it('TC-R1-03-91 (step 4) the lowest id of the rows older than the limit; a new unlinked row is ok', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    const { linked, maxSeq } = await head('audit_change');
    await insertUnlinked('audit_change', '1 minute');
    expect(await check('audit_change')).toEqual(ok(linked, maxSeq));
    const x = await insertUnlinked('audit_change', '2 hours');
    const y = await insertUnlinked('audit_change', '3 hours');
    const result = {
      reason: 'unlinked_row_too_old' as const,
      checkedRows: linked,
      lastSeq: maxSeq,
    };
    expect(await check('audit_change')).toEqual(broken({ ...result, oldestUnlinkedId: x }));
    expect(await check('audit_change', { unlinkedMaxAgeMinutes: 150 })).toEqual(
      broken({ ...result, oldestUnlinkedId: y }),
    );
    expect(await check('audit_change', { unlinkedMaxAgeMinutes: 240 })).toEqual(ok(linked, maxSeq));
  });

  it('TC-R1-03-91 (step 4) an old unlinked audit_event row breaks the audit_event check only', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    const { linked, maxSeq } = await head('audit_event');
    const id = await insertUnlinked('audit_event', '2 hours');
    expect(await check('audit_event')).toEqual(
      broken({
        reason: 'unlinked_row_too_old',
        oldestUnlinkedId: id,
        checkedRows: linked,
        lastSeq: maxSeq,
      }),
    );
    expect((await check('audit_change')).status).toBe('ok');
  });

  it('TC-R1-03-91 (step 4) audit_event: the lowest id of the rows older than the limit', async () => {
    const drive = await fresh();
    await changes(drive, 2);
    const { linked, maxSeq } = await head('audit_event');
    await insertUnlinked('audit_event', '1 minute');
    const x = await insertUnlinked('audit_event', '2 hours');
    const y = await insertUnlinked('audit_event', '3 hours');
    const result = {
      reason: 'unlinked_row_too_old' as const,
      checkedRows: linked,
      lastSeq: maxSeq,
    };
    expect(await check('audit_event')).toEqual(broken({ ...result, oldestUnlinkedId: x }));
    expect(await check('audit_event', { unlinkedMaxAgeMinutes: 150 })).toEqual(
      broken({ ...result, oldestUnlinkedId: y }),
    );
    expect(await check('audit_event', { unlinkedMaxAgeMinutes: 240 })).toEqual(ok(linked, maxSeq));
  });

  it('TC-R1-03-91 (order) with 2 problems, the first step and the first test of a row win', async () => {
    const drive = await fresh();
    await changes(drive, 5);
    const { maxSeq } = await head('audit_change');
    await insertUnlinked('audit_change', '2 hours');
    await chainCheckRows([{ database: DRIVE, table: 'audit_change', lastSeq: maxSeq + 5 }]);
    // Steps 3 and 4.
    expect(await check('audit_change')).toMatchObject({
      reason: 'missing_row',
      firstBrokenSeq: maxSeq + 1,
      oldestUnlinkedId: null,
    });
    // Steps 2, 3 and 4. In the row: a wrong prev_hash and a wrong hash.
    await world.guardOff(DRIVE, (admin) =>
      admin.query("update audit_change set prev_hash = repeat('f', 64) where seq = 4"),
    );
    expect(await check('audit_change')).toMatchObject({
      reason: 'hash_mismatch',
      firstBrokenSeq: 4,
      oldestUnlinkedId: null,
    });
    // A missing row before it.
    await world.guardOff(DRIVE, (admin) => admin.query('delete from audit_change where seq = 2'));
    expect(await check('audit_change')).toMatchObject({
      reason: 'missing_row',
      firstBrokenSeq: 2,
    });
    // Step 1 before all.
    await asOwner(['disable application audit_row']);
    try {
      expect(await check('audit_change')).toEqual(
        broken({ reason: 'trigger_missing', triggerTable: 'application' }),
      );
    } finally {
      await asOwner(['enable application audit_row']);
    }
  });

  it('TC-R1-03-91 (lookup) prb_central and the server of a drive from drive_database; every pool is closed', async () => {
    await fresh();
    expect(await appSessions()).toBe(0);
    await expectBothOk(CENTRAL);
    await expectBothOk(DRIVE);
    expect(await appSessions()).toBe(0);

    const unknown = await rejection(check('audit_change', { database: driveDb('drive_zz') }));
    expect(unknown).toBeInstanceOf(Error);
    expect((unknown as Error).message).toBe('unknown_audit_database');
    expect(await appSessions()).toBe(0);

    // The drive is on the server of its drive_database row, not on the server of the URL.
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query("update drive_database set port = 1 where drive_code = 'drive_a'"),
    );
    const refused = await rejection(check('audit_change'));
    expect(refused).toBeInstanceOf(Error);
    for (const secret of [APP.password, 'postgres://']) {
      expect((refused as Error).message).not.toContain(secret);
    }
    expect(await appSessions()).toBe(0);
  });
});
