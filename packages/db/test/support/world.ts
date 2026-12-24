// One PostgreSQL server for a test file. Roles are server-wide, so each test file starts its own
// container (vitest.config.ts sets TEST_POSTGRES_URL to empty).
import { startPostgres, testPassword } from '@prb/testing';
import pg from 'pg';
import { bootstrapRoles, createDriveDatabase, migrateCentral } from '../../src/index.js';
import { dropPrbDatabases } from './sql.js';

// Made at run time for each test process (no password text in the repository).
export const MIGRATOR_PASSWORD = testPassword('mig');
export const APP_PASSWORD = testPassword('app');
// The login prb_admin of the admin group of the API (R1-117), not the superuser of the server.
export const ADMIN_PASSWORD = testPassword('admin');
export const OTP_DIR_PASSWORD = testPassword('otpdir');
// The login prb_recorder of the process that records a version (R1-108).
export const RECORDER_PASSWORD = testPassword('recorder');
export const SQL_USER_1 = { user: 'sql_user_1', password: testPassword('sql') };
export const SQL_WRITER_1 = { user: 'sql_writer_1', password: testPassword('sqlw') };
export const PROBE = { user: 'prb_probe', password: testPassword('probe') };

export interface World {
  adminUrl: string; // superuser, database postgres
  host: string;
  port: number;
  migratorUrl: string; // prb_migrator on prb_central
  appUrl: string; // prb_app on prb_central
  urlFor(user: string, password: string, database: string): string;
  admin(database: string): Promise<pg.Client>; // superuser client, the caller ends it
  as(user: string, password: string, database: string): Promise<pg.Client>;
  reset(): Promise<void>; // drop each database prb_*; keep the roles
  stateR(): Promise<void>; // reset() + bootstrapRoles with the test passwords
  stateC(): Promise<void>; // stateR() + migrateCentral with the migration login
  drives(...codes: string[]): Promise<void>; // stateC() + createDriveDatabase for each code
  stop(): Promise<void>;
}

export async function startWorld(): Promise<World> {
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

  const connect = async (url: string): Promise<pg.Client> => {
    const client = new pg.Client({ connectionString: url });
    // An idle client of a stopped server must not stop the process.
    client.on('error', () => undefined);
    await client.connect();
    return client;
  };

  const world: World = {
    adminUrl,
    host: base.hostname,
    port: Number(base.port),
    migratorUrl: urlFor('prb_migrator', MIGRATOR_PASSWORD, 'prb_central'),
    appUrl: urlFor('prb_app', APP_PASSWORD, 'prb_central'),
    urlFor,
    admin: (database) => connect(urlFor(adminUser, adminPassword, database)),
    as: (user, password, database) => connect(urlFor(user, password, database)),
    reset: () => dropPrbDatabases(adminUrl),
    async stateR() {
      await world.reset();
      await bootstrapRoles(adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });
    },
    async stateC() {
      await world.stateR();
      await migrateCentral({ url: world.migratorUrl });
    },
    async drives(...codes) {
      await world.stateC();
      for (const code of codes) {
        await createDriveDatabase({ code }, { url: world.migratorUrl });
      }
    },
    stop: () => service.stop(),
  };
  return world;
}
