// runAuditChainCheck (design 14.3): the chain check job. It checks both audit tables of
// prb_central and of each ready drive, logs each problem without a value of a row, writes 1
// audit_chain_check row for each entry in 1 withAudit on the central database, then logs 1 info
// line. A drive that does not answer gets 'unavailable' entries and 1 error line; any other error
// and a central database that does not answer make the run fail. Each test starts from state A
// with SEED_ROWS linked rows in each audit table of prb_central, drive_a and drive_b (C2).
import { createServer } from 'node:net';
import { bootstrapRoles, createDriveDatabase } from '@prb/db';
import {
  APP,
  APP_PASSWORD,
  CTX1,
  MIGRATOR,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  driveDb,
  rejection,
  seedLinkedRows,
  startAuditWorld,
  startSecondServer,
  withAdmin,
  withLogin,
  type AuditWorld,
  type SecondServer,
} from '@prb/test-world';
import { sql, type Kysely, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  runAuditChainCheck,
  withAudit,
  type AuditChainCheckEntry,
  type AuditLogger,
  type AuditTable,
} from '../src/index.js';
import {
  CENTRAL,
  DRIVE_A,
  DRIVE_B,
  ROW_IP,
  ROW_NAME,
  SEED_ROWS,
  hashLine,
  resetAuditTables,
  seedRows,
} from './support/audit-reset.js';

const DRIVE_BIG = driveDb('drive_big');
const DRIVE_N = driveDb('drive_n');
const DRIVE_AA = driveDb('drive_aa');
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const SECRETS = [APP_PASSWORD, MIGRATOR_PASSWORD, 'postgres://'];
const BIG_ROWS = 20_000;
const SEED_CHUNK = 1000;

let world: AuditWorld;
let s2: SecondServer;

beforeAll(async () => {
  world = await startAuditWorld();
  s2 = await startSecondServer();
  await bootstrapRoles(s2.adminUrl, {
    PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
    PRB_APP_PASSWORD: APP_PASSWORD,
    PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
    PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
    PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
  });
});

afterAll(async () => {
  await s2.remove();
  await world.stop();
});

interface LogLine {
  level: 'info' | 'error';
  fields: object;
  message?: string;
}

function recorder(): { logger: AuditLogger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  const push = (level: LogLine['level'], fields: object, message?: string): void => {
    lines.push({ level, fields, ...(message === undefined ? {} : { message }) });
  };
  return {
    lines,
    logger: {
      info(fields, message) {
        push('info', fields, message);
      },
      error(fields, message) {
        push('error', fields, message);
      },
    },
  };
}

interface Run {
  entries: AuditChainCheckEntry[];
  lines: LogLine[];
}

async function run(): Promise<Run> {
  const log = recorder();
  const result = await runAuditChainCheck({
    centralDatabaseUrl: world.appUrl,
    logger: log.logger,
    unlinkedMaxAgeMinutes: 60,
  });
  return { entries: result.entries, lines: log.lines };
}

// State A (with the more drives), then the audit tables of SEED_ROWS rows.
async function fresh(...moreDrives: string[]): Promise<void> {
  await world.stateA(...moreDrives);
  await resetAuditTables(world);
}

function ok(
  database: string,
  table: AuditTable,
  checkedRows = SEED_ROWS,
  lastSeq: number | null = SEED_ROWS,
): AuditChainCheckEntry {
  return {
    database,
    table,
    status: 'ok',
    checkedRows,
    lastSeq,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
  };
}

function broken(
  database: string,
  table: AuditTable,
  fields: Partial<AuditChainCheckEntry>,
): AuditChainCheckEntry {
  return {
    database,
    table,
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

function unavailable(database: string, table: AuditTable): AuditChainCheckEntry {
  return {
    database,
    table,
    status: 'unavailable',
    checkedRows: 0,
    lastSeq: null,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
  };
}

// The entries of prb_central, drive_a and drive_b, each ok with SEED_ROWS rows, with the given
// entries in place of the default.
function seeded(...changed: readonly AuditChainCheckEntry[]): AuditChainCheckEntry[] {
  return [CENTRAL, DRIVE_A, DRIVE_B].flatMap((database) =>
    TABLES.map(
      (table) =>
        changed.find((entry) => entry.database === database && entry.table === table) ??
        ok(database, table),
    ),
  );
}

function errors(lines: readonly LogLine[]): LogLine[] {
  return lines.filter((line) => line.level === 'error');
}

function infos(lines: readonly LogLine[]): LogLine[] {
  return lines.filter((line) => line.level === 'info');
}

function expectNoSecret(texts: readonly string[]): void {
  for (const text of texts) {
    for (const secret of SECRETS) expect(text).not.toContain(secret);
  }
}

interface CheckRow {
  database_name: string;
  table_name: string;
  status: string;
  checked_rows: number | null;
  last_seq: number | null;
  first_broken_seq: number | null;
  reason: string | null;
}

// The rows of audit_chain_check, in id order.
async function checkRows(): Promise<CheckRow[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<CheckRow>(
      'select database_name, table_name, status, checked_rows::int as checked_rows, last_seq::int as last_seq, first_broken_seq::int as first_broken_seq, reason from audit_chain_check order by id',
    );
    return result.rows;
  });
}

function rowOf(entry: AuditChainCheckEntry): CheckRow {
  return {
    database_name: entry.database,
    table_name: entry.table,
    status: entry.status,
    checked_rows: entry.checkedRows,
    last_seq: entry.lastSeq,
    first_broken_seq: entry.firstBrokenSeq,
    reason: entry.reason,
  };
}

// Waits until the server has no session of prb_app: the run closed each pool.
async function expectNoAppSession(): Promise<void> {
  const deadline = Date.now() + 3000;
  for (;;) {
    const n = await withAdmin(world, 'postgres', async (client) => {
      const result = await client.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where usename = 'prb_app'",
      );
      return result.rows[0]?.n ?? -1;
    });
    if (n === 0) return;
    if (Date.now() > deadline) expect(n).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// One fixed statement on drive_a with the guard off; it changes exactly 1 row.
async function changeOneRow(
  statement: (admin: pg.Client) => Promise<pg.QueryResult>,
): Promise<void> {
  const result = await world.guardOff(DRIVE_A, statement);
  expect(result.rowCount).toBe(1);
}

// An unlinked audit_change row of drive_a with recorded_at = the database time minus age, written
// with the guard off. Returns its id.
async function insertUnlinked(age: string): Promise<string> {
  return world.guardOff(DRIVE_A, async (admin) => {
    const result = await admin.query<{ id: string }>(
      "insert into audit_change (id, recorded_at, db_user, txid, table_name, operation, new_row) values (nextval('audit_change_id_seq'), now() - $1::interval, 'prb_app', 1, 'application', 'INSERT', $2::jsonb) returning id::text as id",
      [age, JSON.stringify({ name: ROW_NAME })],
    );
    return result.rows[0]?.id ?? '';
  });
}

function insertApp(applicationNo: string) {
  return async (trx: Transaction<unknown>): Promise<void> => {
    await sql`insert into application (application_no, name) values (${applicationNo}, ${ROW_NAME})`.execute(
      trx,
    );
  };
}

async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}

// A client of prb_app on a database of the second server.
async function withS2App<T>(database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(s2.adminUrl);
  url.username = APP.user;
  url.password = APP.password;
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function dropS2Drive(): Promise<void> {
  const client = new pg.Client({ connectionString: s2.adminUrl });
  client.on('error', () => undefined);
  await client.connect();
  try {
    await client.query('drop database if exists prb_drive_drive_big with (force)');
  } finally {
    await client.end();
  }
}

describe('runAuditChainCheck', () => {
  it('TC-R1-03-56 the check run writes its results and they are audited', async () => {
    await fresh();

    const { entries, lines } = await run();

    expect(entries).toEqual(seeded());
    expect(await checkRows()).toEqual(entries.map(rowOf));
    // The 6 inserts of audit_chain_check are audited changes of the central database, in 1
    // withAudit with the context of the job.
    const audited = await withAdmin(world, CENTRAL, async (admin) => {
      const change = await admin.query<{
        actor_id: string | null;
        actor_role: string | null;
        ip: string | null;
        database_name: string;
        table: string;
        txid: string;
      }>(
        "select actor_id, actor_role, ip::text as ip, new_row->>'database_name' as database_name, new_row->>'table_name' as table, txid::text as txid from audit_change where table_name = 'audit_chain_check' and operation = 'INSERT' order by id",
      );
      const event = await admin.query<{
        actor_id: string | null;
        actor_role: string | null;
        ip: string | null;
        txid: string;
      }>(
        "select actor_id, actor_role, ip::text as ip, txid::text as txid from audit_event where action = 'audit.chain_check'",
      );
      return { change: change.rows, event: event.rows };
    });
    expect(audited.event).toHaveLength(1);
    const txid = audited.event[0]?.txid;
    expect(audited.event[0]).toEqual({
      actor_id: 'audit-chain-check',
      actor_role: 'system',
      ip: null,
      txid,
    });
    expect(audited.change).toEqual(
      entries.map((entry) => ({
        actor_id: 'audit-chain-check',
        actor_role: 'system',
        ip: null,
        database_name: entry.database,
        table: entry.table,
        txid,
      })),
    );
    expect(errors(lines)).toEqual([]);
    expect(infos(lines)).toHaveLength(1);
    expect(infos(lines)[0]?.fields).toEqual({
      event: 'audit_chain_check_run',
      ok: 6,
      broken: 0,
      unavailable: 0,
      failed: 0,
    });
    expectNoSecret(lines.map((line) => JSON.stringify(line)));
    await expectNoAppSession();
  });

  it('TC-R1-03-56 (not ready) a drive that is not ready has no entry and no row', async () => {
    await world.stateA();
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      await client.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_c1', $1, $2, 'prb_drive_drive_c1', 'creating'), ('drive_f1', $1, $2, 'prb_drive_drive_f1', 'failed')",
        [world.host, world.port],
      );
    });
    // The databases exist: a check of a drive that is not ready would reach them.
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_c1 owner prb_owner');
      await client.query('create database prb_drive_drive_f1 owner prb_owner');
    });
    await resetAuditTables(world);

    const { entries, lines } = await run();

    expect(entries).toEqual(seeded());
    expect(await checkRows()).toEqual(entries.map(rowOf));
    expect(errors(lines)).toEqual([]);
  });

  it.each([
    [
      '(a) new_row',
      (admin: pg.Client) =>
        admin.query(
          "update audit_change set new_row = jsonb_set(new_row, '{payment_state}', '\"failed\"') where seq = 10",
        ),
    ],
    [
      '(b) reason',
      (admin: pg.Client) =>
        admin.query("update audit_change set reason = 'changed' where seq = 10"),
    ],
    [
      '(c) ip',
      (admin: pg.Client) =>
        admin.query("update audit_change set ip = '198.51.100.9' where seq = 10"),
    ],
    [
      '(d) recorded_at',
      (admin: pg.Client) =>
        admin.query(
          "update audit_change set recorded_at = recorded_at + interval '1 second' where seq = 10",
        ),
    ],
    [
      '(e) db_user',
      (admin: pg.Client) =>
        admin.query("update audit_change set db_user = 'prb_owner' where seq = 10"),
    ],
    [
      '(f) linked_at',
      (admin: pg.Client) =>
        admin.query(
          "update audit_change set linked_at = linked_at + interval '1 second' where seq = 10",
        ),
    ],
    [
      '(g) id',
      (admin: pg.Client) =>
        admin.query("update audit_change set id = nextval('audit_change_id_seq') where seq = 10"),
    ],
  ])(
    'TC-R1-03-57 %s: a changed row of drive_a breaks its chain at seq 10',
    async (_, statement) => {
      await fresh();
      await changeOneRow(statement);

      const { entries, lines } = await run();

      expect(entries).toEqual(
        seeded(
          broken(DRIVE_A, 'audit_change', {
            checkedRows: 9,
            lastSeq: 9,
            firstBrokenSeq: 10,
            reason: 'hash_mismatch',
          }),
        ),
      );
      expect(errors(lines)).toHaveLength(1);
      expect(errors(lines)[0]?.fields).toEqual({
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_change',
        seq: 10,
        reason: 'hash_mismatch',
      });
      for (const line of lines) {
        const text = JSON.stringify(line);
        for (const value of [ROW_NAME, ROW_IP, '198.51.100.9', 'prb_owner']) {
          expect(text).not.toContain(value);
        }
      }
      expect(infos(lines)[0]?.fields).toEqual({
        event: 'audit_chain_check_run',
        ok: 5,
        broken: 1,
        unavailable: 0,
        failed: 0,
      });
      expect(await checkRows()).toEqual(entries.map(rowOf));
    },
  );

  it('TC-R1-03-58 a row with a false prev_hash breaks the chain at its seq', async () => {
    await fresh();
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query("set timezone to 'UTC'");
      const inserted = await admin.query<{ id: string; line: string }>(
        "insert into audit_event (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, actor_role, action) values (nextval('audit_event_id_seq'), 101, $1, $2, now(), now(), 'prb_app', 1101, 'system', 'test.forged') returning id::text as id, to_jsonb(audit_event)::text as line",
        ['f'.repeat(64), '0'.repeat(64)],
      );
      const row = inserted.rows[0];
      if (row === undefined) throw new Error('no row');
      await admin.query('update audit_event set hash = $1 where id = $2', [
        hashLine(row.line),
        row.id,
      ]);
    });

    const { entries, lines } = await run();

    expect(entries).toEqual(
      seeded(
        broken(DRIVE_A, 'audit_event', {
          checkedRows: 100,
          lastSeq: 100,
          firstBrokenSeq: 101,
          reason: 'prev_hash_mismatch',
        }),
      ),
    );
    expect(errors(lines).map((line) => line.fields)).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_event',
        seq: 101,
        reason: 'prev_hash_mismatch',
      },
    ]);
  });

  it('TC-R1-03-59 a deleted last row is a missing row after the first run', async () => {
    await fresh();
    expect((await run()).entries).toEqual(seeded());
    await changeOneRow((admin) => admin.query('delete from audit_change where seq = 100'));

    const { entries, lines } = await run();

    const entry = broken(DRIVE_A, 'audit_change', {
      checkedRows: 99,
      lastSeq: 99,
      firstBrokenSeq: 100,
      reason: 'missing_row',
    });
    expect(entries).toEqual(seeded(entry));
    expect(errors(lines).map((line) => line.fields)).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_change',
        seq: 100,
        reason: 'missing_row',
      },
    ]);
    // The rows of the first run (last_seq 100), then the rows of this run.
    const rows = await checkRows();
    expect(rows).toHaveLength(12);
    expect(rows.slice(6)).toEqual(entries.map(rowOf));
    expect(
      rows.slice(6).find((row) => row.database_name === DRIVE_A && row.status === 'broken'),
    ).toEqual({
      database_name: DRIVE_A,
      table_name: 'audit_change',
      status: 'broken',
      checked_rows: 99,
      last_seq: 99,
      first_broken_seq: 100,
      reason: 'missing_row',
    });
  });

  it('TC-R1-03-60 an emptied audit table is a missing row at seq 1 after the first run', async () => {
    await fresh();
    expect((await run()).entries).toEqual(seeded());
    await world.guardOff(DRIVE_A, (admin) => admin.query('truncate audit_change'));

    const { entries } = await run();

    expect(entries).toEqual(
      seeded(
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 0,
          lastSeq: null,
          firstBrokenSeq: 1,
          reason: 'missing_row',
        }),
      ),
    );
  });

  it('TC-R1-03-62 an audit table with no row is ok with 0 checked rows', async () => {
    await fresh('drive_n');

    const { entries } = await run();

    expect(entries.map((entry) => [entry.database, entry.table])).toEqual(
      [CENTRAL, DRIVE_A, DRIVE_B, DRIVE_N].flatMap((database) =>
        TABLES.map((table) => [database, table]),
      ),
    );
    expect(entries.find((e) => e.database === DRIVE_N && e.table === 'audit_event')).toEqual(
      ok(DRIVE_N, 'audit_event', 0, null),
    );
    expect(entries.every((entry) => entry.status === 'ok')).toBe(true);
  });

  it('TC-R1-03-63 a disabled data trigger of drive_a breaks its audit_change entry', async () => {
    await fresh();
    await withLogin(world, MIGRATOR, DRIVE_A, async (client) => {
      await client.query('set role prb_owner');
      await client.query('alter table application disable trigger audit_row');
    });

    const { entries, lines } = await run();

    expect(entries).toEqual(
      seeded(
        broken(DRIVE_A, 'audit_change', {
          reason: 'trigger_missing',
          triggerTable: 'application',
        }),
      ),
    );
    expect(errors(lines).map((line) => line.fields)).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_change',
        seq: null,
        reason: 'trigger_missing',
        triggerTable: 'application',
      },
    ]);
    expect(await checkRows()).toEqual(entries.map(rowOf));
  });

  it('TC-R1-03-63 a dropped trigger of prb_central breaks its audit_change entry', async () => {
    await fresh();
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query('drop trigger audit_row on drive_database'),
    );

    const { entries, lines } = await run();

    expect(entries).toEqual(
      seeded(
        broken(CENTRAL, 'audit_change', {
          reason: 'trigger_missing',
          triggerTable: 'drive_database',
        }),
      ),
    );
    expect(errors(lines).map((line) => line.fields)).toEqual([
      {
        event: 'audit_chain_broken',
        database: CENTRAL,
        table: 'audit_change',
        seq: null,
        reason: 'trigger_missing',
        triggerTable: 'drive_database',
      },
    ]);
  });

  it('TC-R1-03-64 a stopped drive server gives unavailable entries, and ok entries after its restart', async () => {
    await dropS2Drive();
    await world.stateA();
    await createDriveDatabase(
      { code: 'drive_big', host: s2.host, port: s2.port },
      { url: world.migratorUrl },
    );
    // Audit rows of drive_big: the history of its migration files and 3 more rows, all linked.
    await withS2App(DRIVE_BIG, async (client) => {
      for (let i = 0; i < 3; i += 1) {
        await client.query(
          "insert into audit_change (table_name, operation) values ('application', 'INSERT')",
        );
      }
      await client.query("select audit_link('audit_event'), audit_link('audit_change')");
    });
    const bigRows = await withS2App(DRIVE_BIG, async (client) => {
      const result = await client.query<{ event: number; change: number }>(
        'select (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change',
      );
      return result.rows[0] ?? { event: -1, change: -1 };
    });
    expect(bigRows.change).toBeGreaterThan(3);
    await resetAuditTables(world);
    await s2.stop();
    try {
      const first = await run();

      expect(first.entries).toEqual([
        ...seeded(),
        unavailable(DRIVE_BIG, 'audit_event'),
        unavailable(DRIVE_BIG, 'audit_change'),
      ]);
      expect(errors(first.lines).map((line) => line.fields)).toEqual([
        { event: 'audit_database_unavailable', database: DRIVE_BIG, drive: 'drive_big' },
      ]);
      expect(infos(first.lines)[0]?.fields).toEqual({
        event: 'audit_chain_check_run',
        ok: 6,
        broken: 0,
        unavailable: 2,
        failed: 0,
      });
      expectNoSecret(first.lines.map((line) => JSON.stringify(line)));
      expect(await checkRows()).toEqual(first.entries.map(rowOf));
    } finally {
      await s2.start();
    }

    const second = await run();

    expect(second.entries).toEqual([
      ...seeded(),
      ok(DRIVE_BIG, 'audit_event', bigRows.event, bigRows.event === 0 ? null : bigRows.event),
      ok(DRIVE_BIG, 'audit_change', bigRows.change, bigRows.change),
    ]);
    expect(errors(second.lines)).toEqual([]);
  });

  it('TC-R1-03-64 (error) a drive error that is not unavailability gives failed entries, and the run goes on', async () => {
    await fresh();
    // A ready drive whose database has no audit function: the check fails with 42883. In "C"
    // order drive_aa comes before drive_b.
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        ['drive_aa', world.host, world.port, DRIVE_AA, 'ready'],
      );
    });
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_aa owner prb_owner');
      await client.query('grant connect on database prb_drive_drive_aa to prb_app');
    });

    // The run does not throw: a retry would write the rows of the other entries again.
    const { entries, lines } = await run();

    const failedEntries = TABLES.map((table) => ({
      ...unavailable(DRIVE_AA, table),
      status: 'failed' as const,
    }));
    expect(entries).toEqual([...seeded().slice(0, 4), ...failedEntries, ...seeded().slice(4)]);
    // 1 error line for each failed table: the names and the codes, never the message.
    expect(errors(lines).map((line) => line.fields)).toEqual(
      TABLES.map((table) => ({
        event: 'audit_table_failed',
        database: DRIVE_AA,
        table,
        errorName: 'error',
        errorCode: '42883',
      })),
    );
    expect(infos(lines).map((line) => line.fields)).toEqual([
      { event: 'audit_chain_check_run', ok: 6, broken: 0, unavailable: 0, failed: 2 },
    ]);
    // No audit_chain_check row for a failed entry.
    expect(await checkRows()).toEqual(seeded().map(rowOf));
    expectNoSecret(lines.map((line) => JSON.stringify(line)));
    await expectNoAppSession();
  });

  it('TC-R1-03-64 (central error) a central error that is not unavailability makes the run throw at once', async () => {
    await fresh();
    await withAdmin(world, CENTRAL, (client) =>
      client.query('revoke execute on function audit_trigger_problems() from prb_app'),
    );
    const log = recorder();

    const error = await rejection(
      runAuditChainCheck({
        centralDatabaseUrl: world.appUrl,
        logger: log.logger,
        unlinkedMaxAgeMinutes: 60,
      }),
    );

    expect(error).toMatchObject({ code: '42501' });
    expect(log.lines).toEqual([]);
    expect(await checkRows()).toEqual([]);
    await expectNoAppSession();
  });

  it('TC-R1-03-64 (central) the run throws when the central database does not answer', async () => {
    const url = new URL(world.appUrl);
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());
    const log = recorder();

    const error = await rejection(
      runAuditChainCheck({
        centralDatabaseUrl: url.toString(),
        logger: log.logger,
        unlinkedMaxAgeMinutes: 60,
      }),
    );

    expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    expect(log.lines).toEqual([]);
    expectNoSecret([String(error), JSON.stringify(error)]);
  });

  it('TC-R1-03-65 the run is ok while audited inserts and links run at the same time', async () => {
    await fresh();
    // In parts of SEED_CHUNK rows: each part is 1 transaction, and 20 000 savepoints in 1
    // transaction use up the lock table of the server ("out of shared memory").
    for (let from = SEED_ROWS + 1; from <= BIG_ROWS; from += SEED_CHUNK) {
      const to = Math.min(from + SEED_CHUNK - 1, BIG_ROWS);
      await seedLinkedRows(
        world,
        DRIVE_A,
        'audit_change',
        seedRows('audit_change', from, to),
        hashLine,
      );
    }
    const n = BIG_ROWS;
    const pools: Kysely<unknown>[] = Array.from({ length: 5 }, () => world.appDb(DRIVE_A, 2));

    const running = run();
    const inserts = pools.map(async (db, p) => {
      for (let i = 0; i < 40; i += 1) {
        await withAudit(db, CTX1, insertApp(`P${String(p)}-${String(i).padStart(3, '0')}`));
      }
    });
    const links = (async () => {
      await world.link(DRIVE_A);
      await world.link(DRIVE_A);
    })();
    const [first, insertResults, linkResult] = await Promise.all([
      running,
      Promise.allSettled(inserts),
      links,
    ]);
    expect(linkResult).toBeUndefined();
    expect(insertResults.map((result) => result.status)).toEqual(Array(5).fill('fulfilled'));
    expect(first.entries.every((entry) => entry.status === 'ok')).toBe(true);

    await world.link(DRIVE_A);
    const second = await run();

    expect(second.entries.every((entry) => entry.status === 'ok')).toBe(true);
    // R1-04: each of the 200 inserts of an application gives 2 audit_change rows (application and
    // summary_outbox), and both are in the chain.
    expect(
      second.entries.find((e) => e.database === DRIVE_A && e.table === 'audit_change'),
    ).toEqual(ok(DRIVE_A, 'audit_change', n + 400, n + 400));
    const unlinked = await withAdmin(world, DRIVE_A, async (admin) => {
      const result = await admin.query<{ n: number }>(
        'select ((select count(*) from audit_event where seq is null) + (select count(*) from audit_change where seq is null))::int as n',
      );
      return result.rows[0]?.n;
    });
    expect(unlinked).toBe(0);
    expect(
      await withAdmin(world, DRIVE_A, async (admin) => {
        const result = await admin.query<{ n: number }>(
          "select count(*)::int as n from application where application_no like 'P%'",
        );
        return result.rows[0]?.n;
      }),
    ).toBe(200);
  }, 300_000);

  it('TC-R1-03-109 an unlinked row older than the limit breaks the entry until it is linked', async () => {
    await fresh();
    await insertUnlinked('59 minutes 50 seconds');

    const first = await run();

    expect(first.entries).toEqual(seeded());

    const u2 = await insertUnlinked('60 minutes 10 seconds');
    const second = await run();

    expect(second.entries).toEqual(
      seeded(
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 100,
          lastSeq: 100,
          oldestUnlinkedId: u2,
          reason: 'unlinked_row_too_old',
        }),
      ),
    );
    expect(errors(second.lines)).toHaveLength(1);
    expect(errors(second.lines)[0]?.fields).toEqual({
      event: 'audit_unlinked_too_old',
      database: DRIVE_A,
      table: 'audit_change',
      id: u2,
    });
    expect(JSON.stringify(errors(second.lines)[0])).not.toContain(ROW_NAME);

    await world.link(DRIVE_A);
    const third = await run();

    expect(third.entries).toEqual(seeded(ok(DRIVE_A, 'audit_change', 102, 102)));
  });
});
