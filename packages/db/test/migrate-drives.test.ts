import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDriveDatabase, migrateAllDrives } from '../src/index.js';
import {
  driveDb,
  historyOf,
  waitForSleeper,
  withAdmin,
  withLogin,
  withMigratorDefault,
} from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { failingDriveState, PROBE } from './support/probe-drives.js';
import { insertDriveRows } from './support/registry-rows.js';
import { startResetProxy } from './support/reset-proxy.js';
import { describeSchema } from './support/schema-description.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function opts(dir: string): { url: string; migrationsDir: string } {
  return { url: world.migratorUrl, migrationsDir: dir };
}

async function hasColumn(code: string, column: string): Promise<boolean> {
  return withAdmin(world, driveDb(code), async (client) => {
    const result = await client.query<{ found: number }>(
      "select 1 as found from information_schema.columns where table_schema = 'public' and table_name = 'application' and column_name = $1",
      [column],
    );
    return result.rows.length > 0;
  });
}

async function driveHistory(code: string): Promise<string[]> {
  return withAdmin(world, driveDb(code), async (client) =>
    (await historyOf(client)).map((row) => row.name),
  );
}

async function schemaVersion(code: string): Promise<string | null> {
  return withAdmin(world, 'prb_central', async (client) => {
    const result = await client.query<{ schema_version: string | null }>(
      'select schema_version from drive_database where drive_code = $1',
      [code],
    );
    return result.rows[0]?.schema_version ?? null;
  });
}

// Waits until a session of prb_migrator in the central database waits for a row lock.
async function waitForLockWait(): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const waiting = await withAdmin(world, 'postgres', async (client) => {
      const result = await client.query(
        "select 1 from pg_stat_activity where datname = 'prb_central' and usename = 'prb_migrator' and wait_event_type = 'Lock'",
      );
      return result.rows.length > 0;
    });
    if (waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('the runner did not wait for the row lock');
}

// The number of sessions that connected to each drive database since the server started.
async function driveSessions(): Promise<Record<string, number>> {
  return withAdmin(world, 'postgres', async (client) => {
    const result = await client.query<{ datname: string; sessions: number }>(
      "select datname, sessions::int as sessions from pg_stat_database where datname like 'prb_drive_%' order by datname",
    );
    return Object.fromEntries(result.rows.map((row) => [row.datname, row.sessions]));
  });
}

async function schemaOf(code: string): Promise<string> {
  return withAdmin(world, driveDb(code), (client) => describeSchema(client));
}

async function indexExists(code: string, index: string): Promise<boolean> {
  return withAdmin(world, driveDb(code), async (client) => {
    const result = await client.query<{ found: number }>(
      "select 1 as found from pg_indexes where schemaname = 'public' and indexname = $1",
      [index],
    );
    return result.rows.length > 0;
  });
}

describe('migrateAllDrives', () => {
  it('TC-R1-02-90 stops and reports the failed drive, rerun completes', async () => {
    const dir = await failingDriveState(world);
    const before = {
      history: {
        drive_a: await driveHistory('drive_a'),
        drive_b: await driveHistory('drive_b'),
        drive_c: await driveHistory('drive_c'),
      },
      version: {
        drive_b: await schemaVersion('drive_b'),
        drive_c: await schemaVersion('drive_c'),
      },
    };

    const first = await migrateAllDrives(opts(dir));
    expect(first).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_b',
      migration: '9202_test_add_probe_index',
      reason: 'migration_failed',
      sqlState: '42P07',
      migrated: ['drive_a'],
      notStarted: ['drive_c'],
    });

    expect(await hasColumn('drive_a', 'probe')).toBe(true);
    expect(await indexExists('drive_a', 'application_probe_idx')).toBe(true);
    expect(await driveHistory('drive_a')).toEqual([
      ...before.history.drive_a,
      '9201_test_add_probe',
      '9202_test_add_probe_index',
    ]);
    expect(await hasColumn('drive_b', 'probe')).toBe(false);
    expect(await driveHistory('drive_b')).toEqual(before.history.drive_b);
    expect(await hasColumn('drive_c', 'probe')).toBe(false);
    expect(await driveHistory('drive_c')).toEqual(before.history.drive_c);
    expect(await schemaVersion('drive_b')).toBe(before.version.drive_b);
    expect(await schemaVersion('drive_c')).toBe(before.version.drive_c);

    await withAdmin(world, driveDb('drive_b'), async (client) => {
      await client.query('set role prb_owner');
      await client.query('drop table x_block');
    });
    const second = await migrateAllDrives(opts(dir));
    expect(second).toMatchObject({
      status: 'ok',
      drives: [
        { code: 'drive_a', applied: [] },
        { code: 'drive_b', applied: ['9201_test_add_probe', '9202_test_add_probe_index'] },
        { code: 'drive_c', applied: ['9201_test_add_probe', '9202_test_add_probe_index'] },
      ],
    });
    const a = await schemaOf('drive_a');
    expect(await schemaOf('drive_b')).toEqual(a);
    expect(await schemaOf('drive_c')).toEqual(a);
  });

  it('TC-R1-02-90 a ready drive without its database is reported as the failed drive', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_c');
    const dir = await testFolder('drive', PROBE);
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('drop database prb_drive_drive_b with (force)');
    });

    const result = await migrateAllDrives(opts(dir));
    expect(result).toEqual({
      status: 'failed',
      drives: [{ code: 'drive_a', applied: ['9201_test_add_probe'] }],
      failedDrive: 'drive_b',
      reason: 'migration_failed',
      sqlState: '3D000',
      migrated: ['drive_a'],
      notStarted: ['drive_c'],
      skipped: [],
    });
    expect(await hasColumn('drive_a', 'probe')).toBe(true);
    expect(await hasColumn('drive_c', 'probe')).toBe(false);
  });

  it('TC-R1-02-38 applies a new file to each drive, in the order of the drive code', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_c');
    const dir = await testFolder('drive', PROBE);

    const result = await migrateAllDrives(opts(dir));
    expect(result).toEqual({
      status: 'ok',
      drives: [
        { code: 'drive_a', applied: ['9201_test_add_probe'] },
        { code: 'drive_b', applied: ['9201_test_add_probe'] },
        { code: 'drive_c', applied: ['9201_test_add_probe'] },
      ],
      skipped: [],
    });
    for (const code of ['drive_a', 'drive_b', 'drive_c']) {
      expect(await hasColumn(code, 'probe')).toBe(true);
      expect((await driveHistory(code)).filter((n) => n === '9201_test_add_probe')).toHaveLength(1);
      expect(await schemaVersion(code)).toBe('9201_test_add_probe');
    }
  });

  it('TC-R1-02-40 a second run applies nothing', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_c');
    const dir = await testFolder('drive', PROBE);
    await migrateAllDrives(opts(dir));
    // The full rows: name, checksum, applied_by and applied_at.
    const fullHistory = (code: string) => withAdmin(world, driveDb(code), historyOf);
    const before = [
      await fullHistory('drive_a'),
      await fullHistory('drive_b'),
      await fullHistory('drive_c'),
    ];

    const again = await migrateAllDrives(opts(dir));
    expect(again.status).toBe('ok');
    if (again.status !== 'ok') throw new Error('unreachable');
    expect(again.drives).toEqual([
      { code: 'drive_a', applied: [] },
      { code: 'drive_b', applied: [] },
      { code: 'drive_c', applied: [] },
    ]);
    expect([
      await fullHistory('drive_a'),
      await fullHistory('drive_b'),
      await fullHistory('drive_c'),
    ]).toEqual(before);
  });

  it('TC-R1-02-41 skips a drive that is not ready', async () => {
    await world.drives('drive_a', 'drive_c');
    await insertDriveRows(world, [
      ['drive_c1', 'creating'],
      ['drive_f1', 'failed'],
    ]);
    const dir = await testFolder('drive', PROBE);

    const result = await migrateAllDrives(opts(dir));
    expect(result.status).toBe('ok');
    expect(result.drives.map((d) => d.code)).toEqual(['drive_a', 'drive_c']);
    expect(result.skipped).toEqual(['drive_c1', 'drive_f1']);
  });

  it('TC-R1-02-44 2 runners at the same time apply each file 1 time', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_c');
    const dir = await testFolder('drive', PROBE);

    const [x, y] = await Promise.all([migrateAllDrives(opts(dir)), migrateAllDrives(opts(dir))]);
    expect(x.status).toBe('ok');
    expect(y.status).toBe('ok');
    for (const code of ['drive_a', 'drive_b', 'drive_c']) {
      const applied = [x, y].flatMap((r) => r.drives.filter((d) => d.code === code));
      expect(applied.flatMap((d) => d.applied)).toEqual(['9201_test_add_probe']);
      expect((await driveHistory(code)).filter((n) => n === '9201_test_add_probe')).toHaveLength(1);
    }
  });

  it('TC-R1-02-44 2 runners at the same time apply each file 1 time under repeatable read', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_c');
    const dir = await testFolder('drive', PROBE);
    // A server or role default of repeatable read must not change the result of TC-R1-02-44.
    await withMigratorDefault(world, 'repeatable read', async () => {
      const [x, y] = await Promise.all([migrateAllDrives(opts(dir)), migrateAllDrives(opts(dir))]);
      expect(x).toMatchObject({ status: 'ok' });
      expect(y).toMatchObject({ status: 'ok' });
      for (const code of ['drive_a', 'drive_b', 'drive_c']) {
        const applied = [x, y].flatMap((r) => r.drives.filter((d) => d.code === code));
        expect(applied.flatMap((d) => d.applied)).toEqual(['9201_test_add_probe']);
        expect((await driveHistory(code)).filter((n) => n === '9201_test_add_probe')).toHaveLength(
          1,
        );
      }
    });
  });

  it('TC-R1-02-44 the central version write waits for a writer of the same row under repeatable read', async () => {
    await world.drives('drive_a');
    const dir = await testFolder('drive', PROBE);
    await withMigratorDefault(world, 'repeatable read', async () => {
      await withAdmin(world, 'prb_central', async (holder) => {
        // Another writer holds the row of drive_a until the runner waits for it.
        await holder.query('begin');
        await holder.query("update drive_database set host = host where drive_code = 'drive_a'");
        const run = migrateAllDrives(opts(dir));
        try {
          await waitForLockWait();
        } finally {
          await holder.query('commit');
        }
        expect(await run).toEqual({
          status: 'ok',
          drives: [{ code: 'drive_a', applied: ['9201_test_add_probe'] }],
          skipped: [],
        });
      });
    });
    expect(await schemaVersion('drive_a')).toBe('9201_test_add_probe');
  });

  it('TC-R1-02-43 a connection lost inside a drive transaction is drive_unavailable', async () => {
    await world.stateC();
    // drive_p is reached through a proxy, which resets the connection while a file runs.
    const proxy = await startResetProxy(world);
    try {
      await createDriveDatabase(
        { code: 'drive_p', host: proxy.host, port: proxy.port },
        { url: world.migratorUrl },
      );
      const dir = await testFolder('drive', { '9205_test_sleep': 'select pg_sleep(30)' });
      const run = migrateAllDrives(opts(dir));
      await waitForSleeper(world, 'prb_migrator');
      proxy.resetAll();
      const result = await run;
      await waitForSleeper(world, 'prb_migrator', true).catch(() => undefined);
      expect(result).toMatchObject({
        status: 'failed',
        failedDrive: 'drive_p',
        reason: 'drive_unavailable',
        migrated: [],
        notStarted: [],
      });
    } finally {
      await proxy.close();
    }
  });

  it('TC-R1-02-45 gives up after the lock timeout and does not block the application', async () => {
    await world.drives('drive_a');
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      await client.query("insert into application (application_no, name) values ('A-0001', 'A')");
    });
    const dir = await testFolder('drive', PROBE);

    await withLogin(
      world,
      { user: 'prb_app', password: APP_PASSWORD },
      driveDb('drive_a'),
      async (app) => {
        await app.query('begin');
        await app.query(
          "update application set payment_state = payment_state where application_no = 'A-0001'",
        );
        const started = Date.now();
        const first = await migrateAllDrives(opts(dir));
        expect(first).toMatchObject({
          status: 'failed',
          failedDrive: 'drive_a',
          reason: 'lock_timeout',
        });
        expect(Date.now() - started).toBeLessThan(15000);
        expect(await hasColumn('drive_a', 'probe')).toBe(false);
        await withAdmin(world, driveDb('drive_a'), async (client) => {
          const view = await client.query("select to_regclass('public.v_application') as v");
          expect(view.rows[0]).toEqual({ v: 'v_application' });
        });
        // An aborted transaction also resolves, with the tag ROLLBACK: the tag must be COMMIT.
        const commit = await app.query('commit');
        expect(commit.command).toBe('COMMIT');
      },
    );

    const second = await migrateAllDrives(opts(dir));
    expect(second.status).toBe('ok');
    expect(await hasColumn('drive_a', 'probe')).toBe(true);
  });

  it('TC-R1-02-47 refuses a changed drive file before any change', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_c');
    const dir = await testFolder('drive', PROBE, {
      name: '0001_standard_schema',
      change: (s) => s.replace('-- ', '--  '),
    });

    const result = await migrateAllDrives(opts(dir));
    expect(result).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_a',
      reason: 'migration_changed',
      migration: '0001_standard_schema',
      migrated: [],
      notStarted: ['drive_b', 'drive_c'],
    });
    for (const code of ['drive_a', 'drive_b', 'drive_c']) {
      expect(await hasColumn(code, 'probe')).toBe(false);
    }
  });

  it('TC-R1-02-48 a new drive has the same schema as a migrated drive', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_c');
    const dir = await testFolder('drive', PROBE);
    await migrateAllDrives(opts(dir));

    await createDriveDatabase({ code: 'drive_d' }, opts(dir));
    expect(await schemaOf('drive_d')).toEqual(await schemaOf('drive_a'));
  });

  it('TC-R1-02-49 refuses the application login before it connects to a drive', async () => {
    await world.drives('drive_a', 'drive_b');
    const dir = await testFolder('drive', PROBE);

    const before = await driveSessions();
    expect(Object.keys(before)).toEqual(['prb_drive_drive_a', 'prb_drive_drive_b']);

    const error = await rejection(migrateAllDrives({ url: world.appUrl, migrationsDir: dir }));
    expect((error as { code?: unknown }).code).toBe('not_migration_login');
    // No session connected to a drive database during the call.
    expect(await driveSessions()).toEqual(before);
    expect(await hasColumn('drive_a', 'probe')).toBe(false);
    expect(await hasColumn('drive_b', 'probe')).toBe(false);
  });

  it('TC-R1-02-57 prb_app gets data changes only on a table that a later file adds', async () => {
    await world.drives('drive_a');
    const dir = await testFolder('drive', {
      '9204_test_new_table': 'create table t_new (id int generated always as identity, v text)',
    });
    await migrateAllDrives(opts(dir));

    await withLogin(
      world,
      { user: 'prb_app', password: APP_PASSWORD },
      driveDb('drive_a'),
      async (app) => {
        const inserted = await app.query<{ id: number }>(
          "insert into t_new (v) values ('x') returning id",
        );
        expect(inserted.rows).toEqual([{ id: 1 }]);
        const rows = await app.query<{ id: number; v: string }>('select id, v from t_new');
        expect(rows.rows).toEqual([{ id: 1, v: 'x' }]);
      },
    );
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      const has = async (role: string, privilege: string): Promise<boolean> => {
        const result = await client.query<{ ok: boolean }>(
          "select has_table_privilege($1, 't_new', $2) as ok",
          [role, privilege],
        );
        return result.rows[0]?.ok === true;
      };
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        expect(await has('prb_app', p)).toBe(true);
      }
      for (const p of ['TRUNCATE', 'REFERENCES', 'TRIGGER']) {
        expect(await has('prb_app', p)).toBe(false);
      }
      for (const p of [
        'SELECT',
        'INSERT',
        'UPDATE',
        'DELETE',
        'TRUNCATE',
        'REFERENCES',
        'TRIGGER',
      ]) {
        expect(await has('prb_read', p)).toBe(false);
      }
    });
  });

  it('TC-R1-02-90 a central failure after a drive commit is thrown, not reported as that drive, and a rerun repairs the version', async () => {
    await world.drives('drive_a', 'drive_b');
    const dir = await testFolder('drive', PROBE);
    const before = await schemaVersion('drive_a');
    // The central write of the version fails with a connection error (SQLSTATE 08006).
    await withAdmin(world, 'prb_central', async (client) => {
      await client.query('set role prb_owner');
      await client.query(
        "create function x_fail() returns trigger language plpgsql as $$ begin raise exception 'central down' using errcode = '08006'; end $$",
      );
      await client.query(
        'create trigger x_fail before update on drive_database for each row execute function x_fail()',
      );
    });

    const error = await rejection(migrateAllDrives(opts(dir)));
    expect(error).toBeInstanceOf(Error);
    expect((error as { code?: unknown }).code).not.toBe('drive_unavailable');
    expect(await hasColumn('drive_a', 'probe')).toBe(true);
    expect(await driveHistory('drive_a')).toContain('9201_test_add_probe');
    expect(await schemaVersion('drive_a')).toBe(before);

    await withAdmin(world, 'prb_central', async (client) => {
      await client.query('set role prb_owner');
      await client.query('drop trigger x_fail on drive_database');
    });
    const again = await migrateAllDrives(opts(dir));
    expect(again).toEqual({
      status: 'ok',
      drives: [
        { code: 'drive_a', applied: [] },
        { code: 'drive_b', applied: ['9201_test_add_probe'] },
      ],
      skipped: [],
    });
    expect(await schemaVersion('drive_a')).toBe('9201_test_add_probe');
    expect(await schemaVersion('drive_b')).toBe('9201_test_add_probe');
  });
});
