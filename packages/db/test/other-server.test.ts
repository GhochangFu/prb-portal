import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DriveUnavailableError,
  bootstrapRoles,
  createDriveConnections,
  createDriveDatabase,
  loadDriveConnectionsConfig,
  migrateAllDrives,
  type DriveConnections,
} from '../src/index.js';
import { inTestActor } from './support/actor.js';
import { withAdmin, withUrl } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { dropPrbDatabases } from './support/sql.js';
import { startSecondServer, type SecondServer } from './support/second-server.js';
import {
  APP_PASSWORD,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  startWorld,
  type World,
} from './support/world.js';

let world: World;
let s2: SecondServer;
let s2Stopped = false;

beforeAll(async () => {
  world = await startWorld();
  s2 = await startSecondServer();
});

afterAll(async () => {
  await s2.remove();
  await world.stop();
});

// The URL of the second server with another database: only the path changes.
function s2Url(database: string): string {
  const url = new URL(s2.adminUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

async function databasesOf(url: string): Promise<string[]> {
  return withUrl(url, async (client) => {
    const result = await client.query<{ datname: string }>(
      'select datname from pg_database where datname like \'prb\\_%\' order by datname collate "C"',
    );
    return result.rows.map((row) => row.datname);
  });
}

beforeEach(async () => {
  await world.stateC();
  if (s2Stopped) {
    await s2.start();
    s2Stopped = false;
  }
  await dropPrbDatabases(s2.adminUrl);
  await bootstrapRoles(s2.adminUrl, {
    PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
    PRB_APP_PASSWORD: APP_PASSWORD,
    PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
    PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
    PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
  });
});

function connect(): DriveConnections {
  return createDriveConnections(loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.appUrl }));
}

describe('a drive on another server', () => {
  it('TC-R1-02-25 a large drive can be on its own server', async () => {
    await createDriveDatabase(
      { code: 'drive_big', host: s2.host, port: s2.port },
      { url: world.migratorUrl },
    );
    const c = connect();
    try {
      const db = await c.get('drive_big');
      await inTestActor(db, (trx) =>
        trx.insertInto('application').values({ application_no: 'BIG-0001', name: 'B' }).execute(),
      );

      expect(await databasesOf(s2.adminUrl)).toContain('prb_drive_drive_big');
      expect(await databasesOf(world.adminUrl)).not.toContain('prb_drive_drive_big');
      await withAdmin(world, 'prb_central', async (client) => {
        const row = await client.query<{ host: string; port: number }>(
          'select host, port from drive_database where drive_code = $1',
          ['drive_big'],
        );
        expect(row.rows).toEqual([{ host: s2.host, port: s2.port }]);
      });
      await withUrl(s2Url('prb_drive_drive_big'), async (client) => {
        const rows = await client.query<{ application_no: string }>(
          'select application_no from application',
        );
        expect(rows.rows).toEqual([{ application_no: 'BIG-0001' }]);
      });
    } finally {
      await c.destroyAll();
    }
  });

  // drive_big on S2 whose first creation failed in a migration: the row is 'failed' with the
  // address of S2, and prb_drive_drive_big is on S2.
  async function failedOnS2(): Promise<void> {
    const dir = await testFolder('drive', { '9101_test_fail': 'select 1/0' });
    const error = await rejection(
      createDriveDatabase(
        { code: 'drive_big', host: s2.host, port: s2.port },
        { url: world.migratorUrl, migrationsDir: dir },
      ),
    );
    expect(error).toMatchObject({ code: 'drive_migration_failed' });
    expect(await registryRow('drive_big')).toEqual({
      host: s2.host,
      port: s2.port,
      state: 'failed',
    });
  }

  async function registryRow(code: string): Promise<unknown> {
    return withAdmin(world, 'prb_central', async (client) => {
      const result = await client.query<{ host: string; port: number; state: string }>(
        'select host, port, state from drive_database where drive_code = $1',
        [code],
      );
      return result.rows[0];
    });
  }

  it('TC-R1-02-23 a retry with no server keeps the stored server', async () => {
    await failedOnS2();

    const created = await createDriveDatabase({ code: 'drive_big' }, { url: world.migratorUrl });
    expect(created.state).toBe('ready');
    expect(await registryRow('drive_big')).toEqual({
      host: s2.host,
      port: s2.port,
      state: 'ready',
    });
    expect(await databasesOf(s2.adminUrl)).toContain('prb_drive_drive_big');
    expect(await databasesOf(world.adminUrl)).not.toContain('prb_drive_drive_big');
  });

  it('TC-R1-02-23 a retry that names another server is refused', async () => {
    await failedOnS2();

    const error = await rejection(
      createDriveDatabase(
        { code: 'drive_big', host: world.host, port: world.port },
        { url: world.migratorUrl },
      ),
    );
    expect(error).toMatchObject({ name: 'DriveExistsError', code: 'drive_exists' });
    expect(await registryRow('drive_big')).toEqual({
      host: s2.host,
      port: s2.port,
      state: 'failed',
    });
    expect(await databasesOf(world.adminUrl)).not.toContain('prb_drive_drive_big');
  });

  it('TC-R1-02-33 a drive on a stopped server fails fast and does not stop another drive', async () => {
    await createDriveDatabase({ code: 'drive_a' }, { url: world.migratorUrl });
    await createDriveDatabase(
      { code: 'drive_big', host: s2.host, port: s2.port },
      { url: world.migratorUrl },
    );
    const c = connect();
    try {
      await sql`select 1`.execute(await c.get('drive_a'));
      await sql`select 1`.execute(await c.get('drive_big'));
      s2Stopped = true;
      await s2.stop();

      const started = Date.now();
      const [big, a] = await Promise.allSettled([
        (async () =>
          sql<{ n: string }>`select count(*) as n from application`.execute(
            await c.get('drive_big'),
          ))(),
        (async () =>
          sql<{ n: string }>`select count(*) as n from application`.execute(
            await c.get('drive_a'),
          ))(),
      ]);

      expect(big.status).toBe('rejected');
      if (big.status !== 'rejected') throw new Error('unreachable');
      expect(big.reason).toBeInstanceOf(DriveUnavailableError);
      expect((big.reason as DriveUnavailableError).code).toBe('drive_unavailable');
      expect(Date.now() - started).toBeLessThan(6000);
      const reason = big.reason as DriveUnavailableError;
      for (const text of [reason.message, String(reason), JSON.stringify(reason)]) {
        expect(text).not.toContain(APP_PASSWORD);
      }
      expect(a.status).toBe('fulfilled');
      if (a.status !== 'fulfilled') throw new Error('unreachable');
      expect(Number(a.value.rows[0]?.n)).toBe(0);
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-43 stops at a drive whose server does not answer, and a rerun completes', async () => {
    await createDriveDatabase({ code: 'drive_a' }, { url: world.migratorUrl });
    await createDriveDatabase(
      { code: 'drive_big', host: s2.host, port: s2.port },
      { url: world.migratorUrl },
    );
    await createDriveDatabase({ code: 'drive_c' }, { url: world.migratorUrl });
    const dir = await testFolder('drive', {
      '9201_test_add_probe': 'alter table application add column probe text',
    });
    const options = { url: world.migratorUrl, migrationsDir: dir };
    s2Stopped = true;
    await s2.stop();

    const first = await migrateAllDrives(options);
    expect(first).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_big',
      reason: 'drive_unavailable',
      migrated: ['drive_a'],
      notStarted: ['drive_c'],
    });
    await withAdmin(world, 'prb_drive_drive_c', async (client) => {
      const columns = await client.query(
        "select 1 from information_schema.columns where table_name = 'application' and column_name = 'probe'",
      );
      expect(columns.rows).toHaveLength(0);
    });

    await s2.start();
    s2Stopped = false;
    const second = await migrateAllDrives(options);
    expect(second).toMatchObject({
      status: 'ok',
      drives: [
        { code: 'drive_a', applied: [] },
        { code: 'drive_big', applied: ['9201_test_add_probe'] },
        { code: 'drive_c', applied: ['9201_test_add_probe'] },
      ],
    });
  });
});
