// runAuditLink (design 14.3, owner answer Q5): the link job. It links the unlinked rows of both
// audit tables of prb_central and of each ready drive, each table in its own short read committed
// transaction as the login of the URL (prb_app). A drive that is not ready is skipped. A drive
// that does not answer gets 'unavailable' entries and 1 error log line, and the run goes on. Any
// other error, and a central database that does not answer, make the run fail (BullMQ tries
// again). No log line and no error holds a URL or a password.
import { createServer } from 'node:net';
import { bootstrapRoles, createDriveDatabase } from '@prb/db';
import {
  APP,
  APP_PASSWORD,
  MIGRATOR,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  driveDb,
  rejection,
  startAuditWorld,
  startSecondServer,
  withAdmin,
  withLogin,
  type AuditWorld,
  type SecondServer,
} from '@prb/test-world';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openAuditDatabases } from '../src/databases.js';
import {
  AuditJobError,
  runAuditLink,
  type AuditLinkEntry,
  type AuditLogger,
} from '../src/index.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const DRIVE_B = driveDb('drive_b');
const DRIVE_C = driveDb('drive_c');
const DRIVE_BIG = driveDb('drive_big');
const DRIVE_AA = driveDb('drive_aa');
const SECRETS = [APP_PASSWORD, MIGRATOR_PASSWORD, 'postgres://'];

let world: AuditWorld;
let s2: SecondServer;
let s2Stopped = false;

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

function linked(database: string, event: number, change: number): AuditLinkEntry[] {
  return [
    { database, table: 'audit_event', status: 'linked', linked: event },
    { database, table: 'audit_change', status: 'linked', linked: change },
  ];
}

function withStatus(database: string, status: 'skipped' | 'unavailable'): AuditLinkEntry[] {
  return [
    { database, table: 'audit_event', status },
    { database, table: 'audit_change', status },
  ];
}

// Direct inserts as prb_app: the database sets the id and the stamps, the link columns are null.
async function insertUnlinkedRows(
  client: pg.Client,
  changes: number,
  events: number,
): Promise<void> {
  for (let i = 0; i < changes; i += 1) {
    await client.query(
      "insert into audit_change (table_name, operation) values ('application', 'INSERT')",
    );
  }
  for (let i = 0; i < events; i += 1) {
    await client.query("insert into audit_event (actor_role, action) values ('system', 'test.x')");
  }
}

function addUnlinked(database: string, changes: number, events: number): Promise<void> {
  return withLogin(world, APP, database, (client) => insertUnlinkedRows(client, changes, events));
}

// Rows of the registry, inserted as prb_migrator (as TC-R1-02-31). Each insert is an audited
// change of drive_database: it adds 1 unlinked audit_change row to prb_central.
// The server of a row is the test server, or the given host and port.
async function registryRows(
  rows: readonly (readonly [
    code: string,
    state: 'creating' | 'ready' | 'failed',
    server?: { host: string; port: number },
  ])[],
): Promise<void> {
  await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
    for (const [code, state, server] of rows) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, server?.host ?? world.host, server?.port ?? world.port, driveDb(code), state],
      );
    }
  });
}

interface TableCount {
  database: string;
  table: string;
  rows: number;
  unlinked: number;
}

// The count of rows and of unlinked rows (seq null) of each audit table of the databases.
async function counts(databases: readonly string[]): Promise<TableCount[]> {
  const all: TableCount[] = [];
  for (const database of databases) {
    await withAdmin(world, database, async (client) => {
      const event = await client.query<{ rows: number; unlinked: number }>(
        'select count(*)::int as rows, count(*) filter (where seq is null)::int as unlinked from audit_event',
      );
      const change = await client.query<{ rows: number; unlinked: number }>(
        'select count(*)::int as rows, count(*) filter (where seq is null)::int as unlinked from audit_change',
      );
      all.push({
        database,
        table: 'audit_event',
        ...(event.rows[0] ?? { rows: -1, unlinked: -1 }),
      });
      all.push({
        database,
        table: 'audit_change',
        ...(change.rows[0] ?? { rows: -1, unlinked: -1 }),
      });
    });
  }
  return all;
}

// Waits until the server has no session of prb_app: the run closed each pool. A pool that stays
// open keeps its idle clients for 10 s.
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

function expectNoSecret(texts: readonly string[]): void {
  for (const text of texts) {
    for (const secret of SECRETS) expect(text).not.toContain(secret);
  }
}

function errorTexts(error: unknown): string[] {
  return [error instanceof Error ? error.message : '', String(error), JSON.stringify(error)];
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

// The second server runs, and has no drive database.
async function freshS2(): Promise<void> {
  if (s2Stopped) {
    await s2.start();
    s2Stopped = false;
  }
  const client = new pg.Client({ connectionString: s2.adminUrl });
  client.on('error', () => undefined);
  await client.connect();
  try {
    await client.query('drop database if exists prb_drive_drive_big with (force)');
  } finally {
    await client.end();
  }
}

// A client of prb_app on the database of the second server.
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

describe('runAuditLink', () => {
  it('TC-R1-03-107 the link run links each database and skips a drive that is not ready', async () => {
    await world.stateA();
    await registryRows([
      ['drive_c1', 'creating'],
      ['drive_f1', 'failed'],
    ]);
    // The databases exist, as in TC-R1-02-31: a link of a drive that is not ready would reach
    // them.
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_c1 owner prb_owner');
      await client.query('create database prb_drive_drive_f1 owner prb_owner');
    });
    await addUnlinked(CENTRAL, 2, 1);
    await addUnlinked(DRIVE_A, 3, 1);
    await addUnlinked(DRIVE_B, 4, 1);
    const before = await counts([CENTRAL, DRIVE_A, DRIVE_B]);
    const log = recorder();

    const result = await runAuditLink({ centralDatabaseUrl: world.appUrl, logger: log.logger });

    // prb_central / audit_change links 4 rows, not 2: the 2 registry inserts of drive_c1 and
    // drive_f1 are audited changes of drive_database, so they added 2 unlinked rows to
    // prb_central.
    expect(result.entries).toEqual([
      ...linked(CENTRAL, 1, 4),
      ...linked(DRIVE_A, 1, 3),
      ...linked(DRIVE_B, 1, 4),
      ...withStatus(driveDb('drive_c1'), 'skipped'),
      ...withStatus(driveDb('drive_f1'), 'skipped'),
    ]);
    expect(before.map((c) => c.unlinked)).toEqual([1, 4, 1, 3, 1, 4]);
    // No row has seq null, and the link adds no audit row.
    expect(await counts([CENTRAL, DRIVE_A, DRIVE_B])).toEqual(
      before.map((c) => ({ ...c, unlinked: 0 })),
    );
    expect(log.lines).toHaveLength(1);
    expect(log.lines[0]).toMatchObject({
      level: 'info',
      fields: { event: 'audit_link_run', linked: 14 },
    });
    expectNoSecret(log.lines.map((line) => JSON.stringify(line)));
    await expectNoAppSession();
  });

  it('TC-R1-03-107 (read committed) the run links when the default of a database is another isolation level', async () => {
    await world.stateA();
    await withAdmin(world, 'postgres', async (client) => {
      await client.query(
        "alter database prb_drive_drive_a set default_transaction_isolation = 'repeatable read'",
      );
    });
    await addUnlinked(DRIVE_A, 2, 1);
    const log = recorder();

    const result = await runAuditLink({ centralDatabaseUrl: world.appUrl, logger: log.logger });

    expect(result.entries).toEqual([
      ...linked(CENTRAL, 0, 0),
      ...linked(DRIVE_A, 1, 2),
      ...linked(DRIVE_B, 0, 0),
    ]);
  });

  it('TC-R1-03-107 (error) a drive error that is not unavailability gives failed entries, and the run goes on', async () => {
    await world.stateA();
    // A ready drive whose database has no audit_link function: the link fails with 42883. In "C"
    // order drive_aa comes before drive_b, so drive_b is linked after it.
    await registryRows([['drive_aa', 'ready']]);
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_aa owner prb_owner');
      await client.query('grant connect on database prb_drive_drive_aa to prb_app');
    });
    await addUnlinked(DRIVE_B, 3, 1);
    const log = recorder();

    const error = await rejection(
      runAuditLink({ centralDatabaseUrl: world.appUrl, logger: log.logger }),
    );

    // After the info line, the run throws: BullMQ tries again, and the job failure is logged.
    expect(error).toBeInstanceOf(AuditJobError);
    expect(error).toMatchObject({ code: 'tables_failed', message: 'tables_failed' });
    // drive_b was linked after the failed drive.
    expect((await counts([DRIVE_B])).map((c) => c.unlinked)).toEqual([0, 0]);
    // 1 error line for each failed table: the names and the codes, never the message.
    expect(log.lines.map((line) => [line.level, line.fields])).toEqual([
      [
        'error',
        {
          event: 'audit_table_failed',
          database: DRIVE_AA,
          table: 'audit_event',
          errorName: 'error',
          errorCode: '42883',
        },
      ],
      [
        'error',
        {
          event: 'audit_table_failed',
          database: DRIVE_AA,
          table: 'audit_change',
          errorName: 'error',
          errorCode: '42883',
        },
      ],
      // linked: 1 registry insert of prb_central and the 4 rows of drive_b.
      ['info', { event: 'audit_link_run', linked: 5, skipped: 0, unavailable: 0, failed: 2 }],
    ]);
    expectNoSecret([...errorTexts(error), ...log.lines.map((line) => JSON.stringify(line))]);
    await expectNoAppSession();
  });

  it('TC-R1-03-107 (central error) a central error that is not unavailability makes the run throw at once', async () => {
    await world.stateA();
    await withAdmin(world, CENTRAL, (client) =>
      client.query('revoke execute on function audit_link(text) from prb_app'),
    );
    await addUnlinked(DRIVE_A, 2, 1);
    const log = recorder();

    const error = await rejection(
      runAuditLink({ centralDatabaseUrl: world.appUrl, logger: log.logger }),
    );

    expect(error).toMatchObject({ code: '42501' });
    expect(log.lines).toEqual([]);
    // The run stopped at prb_central: drive_a was not linked.
    expect((await counts([DRIVE_A])).map((c) => c.unlinked)).toEqual([1, 2]);
    expectNoSecret([...errorTexts(error)]);
    await expectNoAppSession();
  });

  it('TC-R1-03-107 the run throws when the central database does not answer', async () => {
    const url = new URL(world.appUrl);
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());
    const log = recorder();

    const error = await rejection(
      runAuditLink({ centralDatabaseUrl: url.toString(), logger: log.logger }),
    );

    expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    expect(log.lines.filter((line) => line.level === 'info')).toEqual([]);
    expectNoSecret([...errorTexts(error), ...log.lines.map((line) => JSON.stringify(line))]);
  });

  it('TC-R1-03-107 (list) prb_central first, then each drive in "C" order of drive_code', async () => {
    await freshS2();
    await world.stateA();
    await createDriveDatabase(
      { code: 'drive_big', host: s2.host, port: s2.port },
      { url: world.migratorUrl },
    );
    // Inserted after drive_big: the order of the list is not the order of insertion. zeta has a
    // host and a port that no other row has.
    const other = { host: 'db2.example', port: 6543 };
    await registryRows([
      ['zeta', 'failed', other],
      ['drive_ab', 'creating'],
    ]);
    const here = { host: world.host, port: world.port };
    const databases = openAuditDatabases(world.appUrl);
    try {
      expect(await databases.list()).toEqual([
        { database: CENTRAL, driveCode: null, ...here, state: 'ready' },
        { database: DRIVE_A, driveCode: 'drive_a', ...here, state: 'ready' },
        { database: driveDb('drive_ab'), driveCode: 'drive_ab', ...here, state: 'creating' },
        { database: DRIVE_B, driveCode: 'drive_b', ...here, state: 'ready' },
        {
          database: DRIVE_BIG,
          driveCode: 'drive_big',
          host: s2.host,
          port: s2.port,
          state: 'ready',
        },
        { database: driveDb('zeta'), driveCode: 'zeta', ...other, state: 'failed' },
      ]);
    } finally {
      await databases.close();
    }
  });

  // Finding G1: a job that hangs outside the database (for example on a store call) must not keep
  // its transaction and its advisory lock: the server ends a transaction idle for 15 minutes. No
  // statement timeout: a long link of a backlog must not fail.
  it('TC-R1-03-113 (idle transaction) each session of a job pool ends a transaction idle for 15 minutes', async () => {
    await world.stateA();
    const databases = openAuditDatabases(world.appUrl);
    try {
      const drive = await databases.find(DRIVE_A);
      if (drive === undefined) throw new Error('no drive_a');
      for (const db of [databases.central, databases.open(drive)]) {
        const idle = await sql<{
          idle_in_transaction_session_timeout: string;
        }>`show idle_in_transaction_session_timeout`.execute(db);
        expect(idle.rows).toEqual([{ idle_in_transaction_session_timeout: '15min' }]);
        const statement = await sql<{
          statement_timeout: string;
        }>`show statement_timeout`.execute(db);
        expect(statement.rows).toEqual([{ statement_timeout: '0' }]);
      }
    } finally {
      await databases.close();
    }
  });

  it('TC-R1-03-107 a drive server that is stopped does not stop the run', async () => {
    await freshS2();
    await world.stateA('drive_c');
    await createDriveDatabase(
      { code: 'drive_big', host: s2.host, port: s2.port },
      { url: world.migratorUrl },
    );
    await addUnlinked(DRIVE_A, 3, 1);
    await addUnlinked(DRIVE_C, 2, 1);
    await withS2App(DRIVE_BIG, (client) => insertUnlinkedRows(client, 2, 1));
    s2Stopped = true;
    await s2.stop();
    const log = recorder();

    const result = await runAuditLink({ centralDatabaseUrl: world.appUrl, logger: log.logger });

    // "C" order: drive_big comes before drive_c, so the run went on after drive_big.
    expect(result.entries.map((e) => [e.database, e.table, e.status])).toEqual([
      [CENTRAL, 'audit_event', 'linked'],
      [CENTRAL, 'audit_change', 'linked'],
      [DRIVE_A, 'audit_event', 'linked'],
      [DRIVE_A, 'audit_change', 'linked'],
      [DRIVE_B, 'audit_event', 'linked'],
      [DRIVE_B, 'audit_change', 'linked'],
      [DRIVE_BIG, 'audit_event', 'unavailable'],
      [DRIVE_BIG, 'audit_change', 'unavailable'],
      [DRIVE_C, 'audit_event', 'linked'],
      [DRIVE_C, 'audit_change', 'linked'],
    ]);
    expect(result.entries.filter((e) => e.database === DRIVE_BIG)).toEqual(
      withStatus(DRIVE_BIG, 'unavailable'),
    );
    expect(result.entries.filter((e) => e.database === DRIVE_A)).toEqual(linked(DRIVE_A, 1, 3));
    expect(result.entries.filter((e) => e.database === DRIVE_C)).toEqual(linked(DRIVE_C, 1, 2));
    const errors = log.lines.filter((line) => line.level === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields).toEqual({
      event: 'audit_database_unavailable',
      database: DRIVE_BIG,
      drive: 'drive_big',
    });
    expect(log.lines.filter((line) => line.level === 'info')).toHaveLength(1);
    expectNoSecret(log.lines.map((line) => JSON.stringify(line)));
    await expectNoAppSession();
  });
});
