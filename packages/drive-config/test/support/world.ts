// One PostgreSQL server for a test file of `drive-config record`, made with the public functions
// of @prb/db (a copy of packages/db/test/support/world.ts). Roles are server-wide, so each test
// file starts its own container (vitest.config.ts sets TEST_POSTGRES_URL to empty).
import { bootstrapRoles, migrateCentral } from '@prb/db';
import { startPostgres, testPassword } from '@prb/testing';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';

// Made at run time for each test process (no password text in the repository).
export const MIGRATOR_PASSWORD = testPassword('mig');
export const APP_PASSWORD = testPassword('app');
export const ADMIN_PASSWORD = testPassword('admin');
// R1-06: bootstrap also makes the login of the OTP recipient directory.
export const OTP_DIR_PASSWORD = testPassword('otpdir');
// R1-108: the login of the process that records a version.
export const RECORDER_PASSWORD = testPassword('recorder');

/** The rows that a `record` run can add. */
export interface Counts {
  /** The databases `prb_drive_*`. */
  driveDatabases: number;
  /** The rows of `drive_database`. */
  registryRows: number;
  /** The rows of `drive_config_version`. */
  versionRows: number;
  /** The rows of `audit_change` of the table `drive_config_version`. */
  versionChanges: number;
  /** The rows of `audit_event` with the action `drive_config.recorded`. */
  recordEvents: number;
  /** All rows of `audit_change` (a refused run writes none, of any table). */
  auditChanges: number;
  /** All rows of `audit_event` (a refused run writes none, of any action). */
  auditEvents: number;
}

export interface ConfigWorld {
  /** Superuser, database postgres. */
  adminUrl: string;
  host: string;
  port: number;
  /** prb_migrator on prb_central. */
  migratorUrl: string;
  /** prb_app on prb_central. */
  appUrl: string;
  /** prb_admin on prb_central, the login of the admin group of the API. */
  adminGroupUrl: string;
  /** prb_recorder on prb_central. */
  recorderUrl: string;
  urlFor(user: string, password: string, database: string): string;
  /** A superuser client; the caller ends it. */
  admin(database: string): Promise<pg.Client>;
  as(user: string, password: string, database: string): Promise<pg.Client>;
  /** Drops each database prb_*, bootstrapRoles with test passwords, migrateCentral. */
  stateC(): Promise<void>;
  /** audit_link for the 2 audit tables of prb_central, as prb_app. */
  link(): Promise<void>;
  counts(): Promise<Counts>;
  stop(): Promise<void>;
}

async function connect(url: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: url });
  // An idle client of a stopped server must not stop the process.
  client.on('error', () => undefined);
  await client.connect();
  return client;
}

/** Runs `fn` with an open client and always ends the client. */
export async function withClient<T>(
  client: Promise<pg.Client>,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const open = await client;
  try {
    return await fn(open);
  } finally {
    await open.end();
  }
}

/** Drops each database prb_* of the server. A name goes into SQL only through sql.id(). */
async function dropPrbDatabases(adminUrl: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
  pool.on('error', () => undefined);
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    const names = await sql<{
      datname: string;
    }>`select datname from pg_database where datname like 'prb\\_%'`.execute(db);
    for (const row of names.rows) {
      await sql`drop database ${sql.id(row.datname)} with (force)`.execute(db);
    }
  } finally {
    await db.destroy();
  }
}

export async function startConfigWorld(): Promise<ConfigWorld> {
  if (process.env.TEST_POSTGRES_URL !== undefined && process.env.TEST_POSTGRES_URL !== '') {
    throw new Error('TEST_POSTGRES_URL must be empty: each test file needs its own server');
  }
  const service = await startPostgres();
  const base = new URL(service.url);
  const urlFor = (user: string, password: string, database: string): string => {
    const url = new URL(service.url);
    url.username = user;
    url.password = password;
    url.pathname = `/${database}`;
    return url.toString();
  };
  const adminUser = decodeURIComponent(base.username);
  const adminPassword = decodeURIComponent(base.password);
  const adminUrl = urlFor(adminUser, adminPassword, 'postgres');
  const appUrl = urlFor('prb_app', APP_PASSWORD, 'prb_central');

  const world: ConfigWorld = {
    adminUrl,
    host: base.hostname,
    port: Number(base.port),
    migratorUrl: urlFor('prb_migrator', MIGRATOR_PASSWORD, 'prb_central'),
    appUrl,
    adminGroupUrl: urlFor('prb_admin', ADMIN_PASSWORD, 'prb_central'),
    recorderUrl: urlFor('prb_recorder', RECORDER_PASSWORD, 'prb_central'),
    urlFor,
    admin: (database) => connect(urlFor(adminUser, adminPassword, database)),
    as: (user, password, database) => connect(urlFor(user, password, database)),
    async stateC() {
      await dropPrbDatabases(adminUrl);
      await bootstrapRoles(adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });
      await migrateCentral({ url: world.migratorUrl });
    },
    link: () =>
      withClient(connect(appUrl), async (client) => {
        await client.query("select audit_link('audit_event')");
        await client.query("select audit_link('audit_change')");
      }),
    counts: () =>
      withClient(world.admin('prb_central'), async (client) => {
        const result = await client.query<Counts>(
          'select (select count(*) from pg_database where datname like \'prb\\_drive\\_%\')::int as "driveDatabases", (select count(*) from drive_database)::int as "registryRows", (select count(*) from drive_config_version)::int as "versionRows", (select count(*) from audit_change where table_name = \'drive_config_version\')::int as "versionChanges", (select count(*) from audit_event where action = \'drive_config.recorded\')::int as "recordEvents", (select count(*) from audit_change)::int as "auditChanges", (select count(*) from audit_event)::int as "auditEvents"',
        );
        const [row] = result.rows;
        if (row === undefined) {
          throw new Error('no count row');
        }
        return row;
      }),
    stop: () => service.stop(),
  };
  return world;
}
