import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MigrationError, migrateCentral } from '../src/index.js';
import { testFolder } from './support/folders.js';
import { startWorld, type World } from './support/world.js';

const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));

interface HistoryRow {
  name: string;
  checksum: string;
  applied_by: string;
  applied_at: Date;
}

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

async function withClient<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = await world.admin('prb_central');
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

function history(client: pg.Client): Promise<HistoryRow[]> {
  return client
    .query<HistoryRow>(
      'select name, checksum, applied_by, applied_at from schema_migration order by name',
    )
    .then((r) => r.rows);
}

function tables(client: pg.Client): Promise<string[]> {
  return client
    .query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' order by tablename",
    )
    .then((r) => r.rows.map((row) => row.tablename));
}

function realNames(): string[] {
  return readdirSync(CENTRAL_DIR)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.slice(0, -'.sql'.length))
    .sort();
}

const PROBE = { '9001_test_probe': 'create table t_probe (id int)' };

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (e) {
    return e;
  }
  throw new Error('the call did not reject');
}

describe('migrateCentral', () => {
  it('TC-R1-02-06 applies the central files and records the login', async () => {
    await world.stateR();
    await withClient(async (client) => {
      expect(await tables(client)).toEqual([]);
    });

    const result = await migrateCentral({ url: world.migratorUrl });
    expect(result).toEqual({ applied: realNames() });

    await withClient(async (client) => {
      const rows = await history(client);
      for (const name of realNames()) {
        const bytes = readFileSync(`${CENTRAL_DIR}${name}.sql`);
        const matching = rows.filter((row) => row.name === name);
        expect(matching).toHaveLength(1);
        expect(matching[0]?.checksum).toBe(createHash('sha256').update(bytes).digest('hex'));
        expect(matching[0]?.checksum).toMatch(/^[0-9a-f]{64}$/);
        expect(matching[0]?.applied_by).toBe('prb_migrator');
      }
      expect(await tables(client)).toContain('drive_database');
      const owners = await client.query<{ relname: string; owner: string }>(
        `select c.relname, pg_get_userbyid(c.relowner) as owner
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r','v','S')`,
      );
      expect(owners.rows.length).toBeGreaterThanOrEqual(1);
      for (const row of owners.rows) {
        expect(row.owner).toBe('prb_owner');
      }
    });
  });

  it('TC-R1-02-07 a second run applies nothing and changes no history row', async () => {
    await world.stateC();
    await withClient(async (client) => {
      const before = await history(client);
      expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
      expect(await history(client)).toEqual(before);
    });
  });

  it('TC-R1-02-08 applies a new file', async () => {
    await world.stateC();
    await withClient(async (client) => {
      const before = await history(client);
      const dir = await testFolder('central', PROBE);
      const result = await migrateCentral({ url: world.migratorUrl, migrationsDir: dir });
      expect(result).toEqual({ applied: ['9001_test_probe'] });
      const owner = await client.query<{ owner: string }>(
        `select pg_get_userbyid(relowner) as owner from pg_class where relname = 't_probe'`,
      );
      expect(owner.rows).toEqual([{ owner: 'prb_owner' }]);
      const after = await history(client);
      expect(after).toHaveLength(before.length + 1);
      expect(after.map((r) => r.name)).toContain('9001_test_probe');
      expect(after.at(-1)?.name).toBe('9001_test_probe');
    });
  });

  it('TC-R1-02-09 refuses a changed applied file', async () => {
    await world.stateC();
    await withClient(async (client) => {
      const before = await history(client);
      const original = readFileSync(`${CENTRAL_DIR}0001_platform.sql`, 'utf8');
      const dir = await testFolder('central', PROBE, {
        name: '0001_platform',
        change: (s) => s.replace('-- ', '--  '),
      });
      expect(readFileSync(`${dir}/0001_platform.sql`, 'utf8')).not.toBe(original);
      const error = await rejection(migrateCentral({ url: world.migratorUrl, migrationsDir: dir }));
      expect(error).toBeInstanceOf(MigrationError);
      expect(error).toMatchObject({ code: 'migration_changed', migration: '0001_platform' });
      expect(await tables(client)).not.toContain('t_probe');
      expect(await history(client)).toEqual(before);
    });
  });

  it('TC-R1-02-10 refuses a history row without a file', async () => {
    await world.stateC();
    await withClient(async (client) => {
      await client.query('set role prb_owner');
      await client.query(
        "insert into schema_migration (name, checksum) values ('0099_removed', $1)",
        ['a'.repeat(64)],
      );
      await client.query('reset role');
      const before = await history(client);
      const error = await rejection(migrateCentral({ url: world.migratorUrl }));
      expect(error).toBeInstanceOf(MigrationError);
      expect(error).toMatchObject({ code: 'migration_missing', migration: '0099_removed' });
      expect(await history(client)).toHaveLength(before.length);
    });
  });

  it('TC-R1-02-11 refuses a new file that sorts before an applied file', async () => {
    await world.stateC();
    const first = await testFolder('central', PROBE);
    await migrateCentral({ url: world.migratorUrl, migrationsDir: first });
    await withClient(async (client) => {
      const before = await history(client);
      const dir = await testFolder('central', {
        ...PROBE,
        '9000_test_late': 'create table t_late (id int)',
      });
      const error = await rejection(migrateCentral({ url: world.migratorUrl, migrationsDir: dir }));
      expect(error).toBeInstanceOf(MigrationError);
      expect(error).toMatchObject({ code: 'migration_order', migration: '9000_test_late' });
      expect(await history(client)).toEqual(before);
      expect(await tables(client)).not.toContain('t_late');
    });
  });

  it('TC-R1-02-12 rolls back all files of the run when one fails, and shows no secret', async () => {
    await world.stateC();
    await withClient(async (client) => {
      const before = await history(client);
      const dir = await testFolder('central', { ...PROBE, '9002_test_fail': 'select 1/0' });
      const error = await rejection(migrateCentral({ url: world.migratorUrl, migrationsDir: dir }));
      expect(error).toBeInstanceOf(MigrationError);
      expect(error).toMatchObject({
        code: 'migration_failed',
        migration: '9002_test_fail',
        sqlState: '22012',
      });
      const e = error as MigrationError;
      for (const text of [e.message, String(e), JSON.stringify(e)]) {
        expect(text).not.toContain('mig-Test-Pw1');
        expect(text).not.toContain('postgres://');
      }
      expect(await tables(client)).not.toContain('t_probe');
      expect(await history(client)).toEqual(before);

      const fixed = await testFolder('central', PROBE);
      expect(await migrateCentral({ url: world.migratorUrl, migrationsDir: fixed })).toEqual({
        applied: ['9001_test_probe'],
      });
    });
  });

  it('TC-R1-02-13 2 runners at the same time apply each file 1 time', async () => {
    await world.stateC();
    const dir = await testFolder('central', {
      ...PROBE,
      '9003_test_probe2': 'create table t_probe2 (id int)',
    });
    const url = world.migratorUrl;
    const [a, b] = await Promise.all([
      migrateCentral({ url, migrationsDir: dir }),
      migrateCentral({ url, migrationsDir: dir }),
    ]);
    expect([...a.applied, ...b.applied].sort()).toEqual(['9001_test_probe', '9003_test_probe2']);
    await withClient(async (client) => {
      const rows = await history(client);
      expect(rows.filter((r) => r.name === '9001_test_probe')).toHaveLength(1);
      expect(rows.filter((r) => r.name === '9003_test_probe2')).toHaveLength(1);
    });
  });

  it('TC-R1-02-14 refuses the application login', async () => {
    await world.stateR();
    const error = await rejection(migrateCentral({ url: world.appUrl }));
    expect(error).toBeInstanceOf(MigrationError);
    expect(error).toMatchObject({ code: 'not_migration_login' });
    await withClient(async (client) => {
      expect(await tables(client)).toEqual([]);
    });
  });

  it.each([
    ['commit', 'commit;'],
    ['begin after a comment', '-- note\nBEGIN;'],
    ['rollback', 'rollback;'],
    ['concurrently', 'create index concurrently i_probe on schema_migration (name);'],
  ])(
    'TC-R1-02-75 refuses a migration file that controls the transaction (%s)',
    async (_label, text) => {
      await world.stateC();
      await withClient(async (client) => {
        const before = await history(client);
        const dir = await testFolder('central', { '9003_test_tx': text });
        const error = await rejection(
          migrateCentral({ url: world.migratorUrl, migrationsDir: dir }),
        );
        expect(error).toBeInstanceOf(MigrationError);
        expect(error).toMatchObject({
          code: 'migration_not_transactional',
          migration: '9003_test_tx',
        });
        expect(await history(client)).toEqual(before);
        const probe = await client.query<{ r: string | null }>(
          "select to_regclass('i_probe')::text as r",
        );
        expect(probe.rows[0]?.r).toBeNull();
      });
    },
  );

  it('TC-R1-02-75 accepts begin and end inside a do block, a comment and a string', async () => {
    await world.stateC();
    const text = [
      '-- commit; rollback; concurrently',
      "select 'commit; begin; concurrently' as note;",
      'do $$ begin perform 1; end $$;',
      'create table t_do (id int);',
    ].join('\n');
    const dir = await testFolder('central', { '9003_test_tx': text });
    expect(await migrateCentral({ url: world.migratorUrl, migrationsDir: dir })).toEqual({
      applied: ['9003_test_tx'],
    });
    await withClient(async (client) => {
      expect(await tables(client)).toContain('t_do');
    });
  });
});
