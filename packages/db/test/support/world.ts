// One PostgreSQL server for a test file. Roles are server-wide, so each test file starts its own
// container (vitest.config.ts sets TEST_POSTGRES_URL to empty).
import { startPostgres } from '@prb/testing';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { bootstrapRoles, createDriveDatabase, migrateCentral } from '../../src/index.js';
import { dropDatabase } from './sql.js';

export const MIGRATOR_PASSWORD = 'mig-Test-Pw1';
export const APP_PASSWORD = 'app-Test-Pw2';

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
  stateR(): Promise<void>; // reset() + bootstrapRoles with the 2 test passwords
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
    async reset() {
      const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
      pool.on('error', () => undefined);
      const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
      try {
        const names = await sql<{
          datname: string;
        }>`select datname from pg_database where datname like 'prb\_%'`.execute(db);
        for (const row of names.rows) {
          await dropDatabase(db, row.datname);
        }
      } finally {
        await db.destroy();
      }
    },
    async stateR() {
      await world.reset();
      await bootstrapRoles(adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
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
