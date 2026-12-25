// One PostgreSQL server for a test file, with the states of the R1-03 test cases. A copy of the
// support of packages/db/test/support on the public functions of @prb/db (plan change P3). Roles
// are server-wide, so each test file starts its own container.
import { randomBytes } from 'node:crypto';
import { bootstrapRoles, createDriveDatabase, migrateCentral } from '@prb/db';
import { removeContainer } from '@prb/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import type { Login } from './clients.js';
import { testFolder } from './folders.js';
import { createServerLogReader } from './server-log.js';

// The passwords are made at run time for each test process (no password text in the repository;
// CI runs gitleaks on each commit).
function testPassword(label: string): string {
  return `${label}-${randomBytes(12).toString('hex')}`;
}

export const MIGRATOR_PASSWORD = testPassword('mig');
export const APP_PASSWORD = testPassword('app');
export const ADMIN_PASSWORD = testPassword('admin');
export const OTP_DIR_PASSWORD = testPassword('otpdir');
export const RECORDER_PASSWORD = testPassword('recorder');
export const APP: Login = { user: 'prb_app', password: APP_PASSWORD };
export const MIGRATOR: Login = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
// The login of the admin group of the API (R1-117), not the superuser of the server.
export const ADMIN: Login = { user: 'prb_admin', password: ADMIN_PASSWORD };
// The login of the recipient directory of apps/otp (R1-06): EXECUTE on candidate_has_mobile only.
export const OTP_DIR: Login = { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD };
// The login of the process that records a version (R1-108).
export const RECORDER: Login = { user: 'prb_recorder', password: RECORDER_PASSWORD };
// The logins of the test-case file.
export const SQL_USER_1: Login = { user: 'sql_user_1', password: testPassword('sql') };
export const SQL_WRITER_1: Login = { user: 'sql_writer_1', password: testPassword('sqlw') };

const IMAGE = 'postgres:16-alpine';

export interface PsqlResult {
  exitCode: number;
  output: string;
}

export interface AuditWorld {
  adminUrl: string; // superuser, database postgres
  // The database the container was made with. Its health check (pg_isready) connects to it.
  containerDatabase: string;
  host: string;
  port: number;
  migratorUrl: string; // prb_migrator on prb_central
  appUrl: string; // prb_app on prb_central
  adminGroupUrl: string; // prb_admin on prb_central, the login of the admin group of the API
  otpDirUrl: string; // prb_otp_dir on prb_central
  recorderUrl: string; // prb_recorder on prb_central
  urlFor(user: string, password: string, database: string): string;
  admin(database: string): Promise<pg.Client>; // superuser client, the caller ends it
  as(user: string, password: string, database: string): Promise<pg.Client>;
  // A Kysely of prb_app on the database. The world destroys it (stateA, stateU, stop).
  appDb(database: string, poolMax?: number): Kysely<unknown>;
  // All files: prb_central, the drives drive_a, drive_b and the more drives. Then link().
  stateA(...moreDrives: string[]): Promise<void>;
  // Only the files 0001 (R1-02): prb_central and prb_drive_drive_a. A state before 0006 (R1-06):
  // auditTriggerProblems of @prb/db reports audit_record_change: redaction_list_changed there.
  stateU(): Promise<void>;
  // State P (R1-04): only the files 0001 and 0002 of each folder, prb_central and
  // prb_drive_drive_a. Then link(). A state before 0006, as stateU.
  stateP(): Promise<void>;
  // As prb_app: audit_link for audit_event and audit_change. With a database, the keys of the
  // result are the table names; without, each database prb_* is linked and the keys are
  // `<database>.<table>`. The value is the number of rows linked.
  link(database?: string): Promise<Record<string, number>>;
  // `set session_replication_role = replica` in an admin session of the database (no trigger
  // runs), then fn. The session ends after fn.
  guardOff<T>(database: string, fn: (admin: pg.Client) => Promise<T>): Promise<T>;
  sqlUser1(): Promise<void>; // sql_user_1: member of prb_read, CONNECT on central and drive_a
  sqlWriter1(): Promise<void>; // sql_writer_1: CONNECT on drive_a, SELECT and UPDATE on application
  // Runs a psql script inside the PostgreSQL container as the login, with ON_ERROR_STOP. A
  // `copy ... from stdin` of the script reads its lines from the script.
  psql(login: Login, database: string, script: string): Promise<PsqlResult>;
  // The server log (the standard error of PostgreSQL in the container) from the start of the
  // container. It has each line that the server wrote before the call. Read only. Docker cuts a
  // line of more than 16 KiB into parts; a multibyte character at a cut becomes U+FFFD.
  serverLog(): Promise<string>;
  stop(): Promise<void>;
}

// The longest time that serverLog waits for its mark in the log.
const SERVER_LOG_WAIT_MS = 30_000;

// A Kysely of the superuser URL for the time of fn.
async function withAdminDb<T>(
  adminUrl: string,
  fn: (db: Kysely<unknown>) => Promise<T>,
): Promise<T> {
  const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
  pool.on('error', () => undefined);
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

// Drops each database prb_* of the server; keeps the roles.
async function dropPrbDatabases(adminUrl: string): Promise<void> {
  await withAdminDb(adminUrl, async (db) => {
    const names = await sql<{
      datname: string;
    }>`select datname from pg_database where datname like 'prb\_%'`.execute(db);
    for (const row of names.rows) {
      await sql`drop database ${sql.id(row.datname)} with (force)`.execute(db);
    }
  });
}

// Makes the login if the server does not have it (roles are server-wide). `create role` takes no
// parameter: the name is quoted with sql.id, the test password with sql.lit.
async function ensureLogin(adminUrl: string, login: Login, readRole: boolean): Promise<void> {
  await withAdminDb(adminUrl, async (db) => {
    const found = await sql`select 1 from pg_roles where rolname = ${login.user}`.execute(db);
    if (found.rows.length > 0) return;
    if (readRole) {
      await sql`create role ${sql.id(login.user)} login password ${sql.lit(login.password)} in role prb_read`.execute(
        db,
      );
    } else {
      await sql`create role ${sql.id(login.user)} login password ${sql.lit(login.password)}`.execute(
        db,
      );
    }
  });
}

export async function startAuditWorld(): Promise<AuditWorld> {
  const container = await new PostgreSqlContainer(IMAGE).start();
  const base = new URL(container.getConnectionUri());
  const urlFor = (user: string, password: string, database: string): string => {
    const url = new URL(base);
    url.username = user;
    url.password = password;
    url.pathname = `/${database}`;
    return url.toString();
  };
  const adminUser = decodeURIComponent(base.username);
  const adminPassword = decodeURIComponent(base.password);
  const adminUrl = urlFor(adminUser, adminPassword, 'postgres');
  const migratorUrl = urlFor(MIGRATOR.user, MIGRATOR.password, 'prb_central');

  const connect = async (url: string): Promise<pg.Client> => {
    const client = new pg.Client({ connectionString: url });
    // An idle client of a stopped server must not stop the process.
    client.on('error', () => undefined);
    await client.connect();
    return client;
  };
  const admin = (database: string): Promise<pg.Client> =>
    connect(urlFor(adminUser, adminPassword, database));
  const asAdmin = async <T>(database: string, fn: (c: pg.Client) => Promise<T>): Promise<T> => {
    const client = await admin(database);
    try {
      return await fn(client);
    } finally {
      await client.end();
    }
  };

  const appDbs = new Set<Kysely<unknown>>();
  const closeAppDbs = async (): Promise<void> => {
    const open = [...appDbs];
    appDbs.clear();
    await Promise.all(open.map((db) => db.destroy()));
  };
  const stateR = async (): Promise<void> => {
    await closeAppDbs();
    await dropPrbDatabases(adminUrl);
    await bootstrapRoles(adminUrl, {
      PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
    });
  };
  const linkOne = async (database: string): Promise<{ event: number; change: number }> => {
    const client = await connect(urlFor(APP.user, APP.password, database));
    try {
      // Each call in its own transaction, in read committed (the default).
      const event = await client.query<{ n: number }>("select audit_link('audit_event')::int as n");
      const change = await client.query<{ n: number }>(
        "select audit_link('audit_change')::int as n",
      );
      return { event: event.rows[0]?.n ?? -1, change: change.rows[0]?.n ?? -1 };
    } finally {
      await client.end();
    }
  };
  let scripts = 0;

  // 1 log stream for all serverLog reads of the world (server-log.ts).
  const serverLogReader = createServerLogReader({
    open: () => container.logs(),
    waitMs: SERVER_LOG_WAIT_MS,
    newMark: () => `prb-test-world-log-mark-${randomBytes(8).toString('hex')}`,
  });
  const world: AuditWorld = {
    adminUrl,
    containerDatabase: container.getDatabase(),
    host: base.hostname,
    port: Number(base.port),
    migratorUrl,
    appUrl: urlFor(APP.user, APP.password, 'prb_central'),
    adminGroupUrl: urlFor(ADMIN.user, ADMIN.password, 'prb_central'),
    otpDirUrl: urlFor(OTP_DIR.user, OTP_DIR.password, 'prb_central'),
    recorderUrl: urlFor(RECORDER.user, RECORDER.password, 'prb_central'),
    urlFor,
    admin,
    as: (user, password, database) => connect(urlFor(user, password, database)),
    appDb(database, poolMax) {
      const pool = new pg.Pool({
        connectionString: urlFor(APP.user, APP.password, database),
        ...(poolMax === undefined ? {} : { max: poolMax }),
      });
      pool.on('error', () => undefined);
      const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
      appDbs.add(db);
      return db;
    },
    async stateA(...moreDrives) {
      await stateR();
      await migrateCentral({ url: migratorUrl });
      for (const code of ['drive_a', 'drive_b', ...moreDrives]) {
        await createDriveDatabase({ code }, { url: migratorUrl });
      }
      await world.link();
    },
    async stateU() {
      const central = await testFolder('central', {}, undefined, { only: ['0001_platform'] });
      const drive = await testFolder('drive', {}, undefined, { only: ['0001_standard_schema'] });
      await stateR();
      await migrateCentral({ url: migratorUrl, migrationsDir: central });
      await createDriveDatabase({ code: 'drive_a' }, { url: migratorUrl, migrationsDir: drive });
    },
    async stateP() {
      const central = await testFolder('central', {}, undefined, {
        only: ['0001_platform', '0002_audit_log'],
      });
      const drive = await testFolder('drive', {}, undefined, {
        only: ['0001_standard_schema', '0002_audit_log'],
      });
      await stateR();
      await migrateCentral({ url: migratorUrl, migrationsDir: central });
      await createDriveDatabase({ code: 'drive_a' }, { url: migratorUrl, migrationsDir: drive });
      await world.link();
    },
    async link(database) {
      if (database !== undefined) {
        const counts = await linkOne(database);
        return { audit_event: counts.event, audit_change: counts.change };
      }
      const names = await asAdmin('postgres', async (client) => {
        const result = await client.query<{ datname: string }>(
          "select datname from pg_database where datname like 'prb\\_%' order by datname",
        );
        return result.rows.map((row) => row.datname);
      });
      const all: Record<string, number> = {};
      for (const name of names) {
        const counts = await linkOne(name);
        all[`${name}.audit_event`] = counts.event;
        all[`${name}.audit_change`] = counts.change;
      }
      return all;
    },
    guardOff: (database, fn) =>
      asAdmin(database, async (client) => {
        await client.query('set session_replication_role = replica');
        return fn(client);
      }),
    async sqlUser1() {
      await ensureLogin(adminUrl, SQL_USER_1, true);
      await asAdmin('postgres', async (client) => {
        await client.query('grant connect on database prb_central to sql_user_1');
        await client.query('grant connect on database prb_drive_drive_a to sql_user_1');
      });
    },
    async sqlWriter1() {
      await ensureLogin(adminUrl, SQL_WRITER_1, false);
      await asAdmin('postgres', async (client) => {
        await client.query('grant connect on database prb_drive_drive_a to sql_writer_1');
      });
      await asAdmin('prb_drive_drive_a', async (client) => {
        await client.query('grant select, update on application to sql_writer_1');
      });
    },
    async psql(login, database, script) {
      scripts += 1;
      const target = `/tmp/prb-test-${String(scripts)}.sql`;
      await container.copyContentToContainer([{ content: script, target }]);
      const command = ['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1'];
      command.push('-U', login.user, '-d', database, '-f', target);
      const result = await container.exec(command, { env: { PGPASSWORD: login.password } });
      return { exitCode: result.exitCode, output: result.output };
    },
    serverLog() {
      // The mark goes to the server as a parameter; the server writes it after the lines that it
      // wrote before the call.
      return serverLogReader.read((mark) =>
        asAdmin('postgres', async (client) => {
          await client.query("select pg_catalog.set_config('test_world.log_mark', $1, false)", [
            mark,
          ]);
          await client.query(
            "do $$ begin raise log '%', pg_catalog.current_setting('test_world.log_mark'); end $$",
          );
        }),
      );
    },
    async stop() {
      serverLogReader.close();
      await closeAppDbs();
      await removeContainer(container);
    },
  };
  return world;
}

// ctx1 of the test-case file. A plain object: this package does not use the types of @prb/audit.
export const CTX1 = {
  actorId: 'cand-0001',
  actorRole: 'candidate',
  action: 'application.update',
  objectType: 'application',
  objectId: 'A-0001',
  oldValue: { payment_state: null },
  newValue: { payment_state: 'paid' },
  ip: '203.0.113.7',
  device: 'Mozilla/5.0 (Linux; Android 14)',
  requestId: 'req-0001',
} as const;
