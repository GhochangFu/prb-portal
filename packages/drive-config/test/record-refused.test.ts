// Tests of `drive-config record` that refuse the request: a conflict, a configuration or test
// candidates with a fault, a drive that is unknown or not ready, and the errors of the connection.
// A refused request writes no row and no audit row (design §8.4, §14, §16).
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { testPassword } from '@prb/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACTOR,
  FULL_FEE_16000,
  REASON,
  cli,
  corrigendum,
  createdLines,
  expectSafeOutput,
  freePort,
  record,
  removeTrees,
  sampleWithFee,
  setFullFee,
  tree,
} from './support/record.js';
import type { RecordRun } from './support/record.js';
import { CODE, configPath, sample } from './support/trees.js';
import type { JsonObject } from './support/trees.js';
import { MIGRATOR_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

let world: ConfigWorld;

beforeAll(async () => {
  world = await startConfigWorld();
}, 180_000);

afterAll(async () => {
  await removeTrees();
  await world.stop();
});

beforeEach(async () => {
  await world.stateC();
});

/** The rows of a table of prb_central as JSON texts, in key order (fixed table names only). */
function rowTexts(table: 'drive_database' | 'drive_config_version'): Promise<string[]> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result =
      table === 'drive_database'
        ? await client.query<{ text: string }>(
            'select row_to_json(t)::text as text from drive_database t order by drive_code',
          )
        : await client.query<{ text: string }>(
            'select row_to_json(t)::text as text from drive_config_version t order by drive_code, version',
          );
    return result.rows.map((row) => row.text);
  });
}

/** The databases of the server whose name is one of `names`. */
function databases(...names: string[]): Promise<string[]> {
  return withClient(world.admin('postgres'), async (client) => {
    const result = await client.query<{ datname: string }>(
      'select datname from pg_database where datname = any($1) order by datname',
      [names],
    );
    return result.rows.map((row) => row.datname);
  });
}

/** Exam 32 version 1 is recorded. */
async function recordFirst(): Promise<void> {
  const run = await record(world.migratorUrl, await tree());
  expect(run.code).toBe(0);
  expect(run.out).toEqual(createdLines(CODE));
}

/** A refused run: exit code 1, nothing on stdout, safe lines. */
function expectRefused(run: RecordRun, secrets: readonly string[] = [MIGRATOR_PASSWORD]): void {
  expect(run.code).toBe(1);
  expect(run.out).toEqual([]);
  expectSafeOutput(run, secrets);
}

describe('drive-config record (refused)', () => {
  it('TC-R1-10-41 the same version with other content is refused', async () => {
    await recordFirst();
    const before = await world.counts();
    const rows = await rowTexts('drive_config_version');
    const root = await tree([
      {
        edit: (config) => {
          setFullFee(config, 16000);
        },
        candidates: [sampleWithFee(FULL_FEE_16000)],
      },
    ]);
    const run = await record(world.migratorUrl, root);
    expectRefused(run);
    expect(run.err).toEqual(['drive kp_cons_2024 version 1: version_conflict']);
    expect(await rowTexts('drive_config_version')).toEqual(rows);
    expect(await world.counts()).toEqual(before);
  });

  it('TC-R1-10-43 a configuration that fails the loader creates nothing', async () => {
    const before = await world.counts();
    const root = await tree([
      {
        code: 'test_bad_drive',
        edit: (config) => {
          config.closesAt = '2024-02-01T00:00:00+05:30';
        },
      },
      {
        code: 'test_bad_rule',
        edit: (config) => {
          const age = (config.rules as JsonObject).age as JsonObject;
          const [band] = age.bands as JsonObject[];
          if (band === undefined) {
            throw new Error('no band');
          }
          band.maxYears = 101;
        },
      },
    ]);
    const badDrive = await record(world.migratorUrl, root, 'test_bad_drive');
    expectRefused(badDrive);
    expect(badDrive.err).toEqual(['closesAt: closes_before_opens']);
    const badRule = await record(world.migratorUrl, root, 'test_bad_rule');
    expectRefused(badRule);
    expect(badRule.err).toEqual(['rules.age.bands[0].maxYears: invalid_value']);
    expect(await world.counts()).toEqual(before);
    expect(await databases('prb_drive_test_bad_drive', 'prb_drive_test_bad_rule')).toEqual([]);
  });

  it('TC-R1-10-44 test candidates that fail, are missing or show a gap create nothing', async () => {
    const before = await world.counts();
    const root = await tree([
      {
        code: 'test_drive_b',
        edit: (config) => {
          setFullFee(config, 25000);
        },
        candidates: [sample('c32-fee')],
      },
      { code: 'test_drive_d', candidates: null },
      {
        code: 'test_drive_gap',
        edit: (config) => {
          const age = (config.rules as JsonObject).age as JsonObject;
          age.bands = (age.bands as JsonObject[]).filter((band) => band.id !== 'ct');
        },
        more: { gapFields: ['category', 'gender', 'domicile_state', 'service_group'] },
      },
    ]);

    const failed = await record(world.migratorUrl, root, 'test_drive_b');
    expectRefused(failed);
    expect(failed.err[0]).toBe('test_candidates_failed (failed: 1, gaps: 0)');
    expect(
      failed.err.some(
        (line) =>
          line.includes('c32-fee') &&
          line.includes('fee.online') &&
          line.includes('17000') &&
          line.includes('27000'),
      ),
    ).toBe(true);

    const missing = await record(world.migratorUrl, root, 'test_drive_d');
    expectRefused(missing);
    expect(missing.err).toEqual(['test_candidates_missing']);

    const gap = await record(world.migratorUrl, root, 'test_drive_gap');
    expectRefused(gap);
    expect(gap.err[0]).toBe('test_candidates_failed (failed: 0, gaps: 12)');
    const gapLines = gap.err.slice(1);
    expect(gapLines).toHaveLength(12);
    for (const line of gapLines) {
      expect(line).toMatch(/^gap \{.*\}: no_band$/);
    }
    expect(gapLines).toContain(
      'gap {"category":"C","gender":"M","domicile_state":"36","service_group":"N"}: no_band',
    );

    expect(await world.counts()).toEqual(before);
    expect(
      await databases(
        'prb_drive_test_drive_b',
        'prb_drive_test_drive_d',
        'prb_drive_test_drive_gap',
      ),
    ).toEqual([]);
  });

  it('TC-R1-10-45 a drive that is unknown or not ready is refused', async () => {
    await withClient(world.admin('prb_central'), async (client) => {
      await client.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ('test_failed', $1, $2, 'prb_drive_test_failed', 'failed'), ('test_creating', $1, $2, 'prb_drive_test_creating', 'creating')",
        [world.host, world.port],
      );
    });
    const root = await tree([
      { code: 'no_such_drive', version: 2 },
      { code: 'test_failed', version: 2 },
      { code: 'test_creating', version: 2 },
      { code: 'test_failed' },
      { code: 'test_creating' },
    ]);
    const before = await world.counts();
    const registry = await rowTexts('drive_database');

    const unknown = await record(world.migratorUrl, root, 'no_such_drive', 2);
    expectRefused(unknown);
    expect(unknown.err).toEqual(['drive no_such_drive: drive_not_found']);
    for (const [code, version] of [
      ['test_failed', 2],
      ['test_creating', 2],
      ['test_creating', 1],
    ] as const) {
      const run = await record(world.migratorUrl, root, code, version);
      expectRefused(run);
      expect(run.err).toEqual([`drive ${code}: drive_not_ready`]);
    }
    expect(await rowTexts('drive_database')).toEqual(registry);
    expect(await world.counts()).toEqual(before);

    // (d) The retry of R1-02 completes the drive in state failed.
    const retry = await record(world.migratorUrl, root, 'test_failed');
    expect(retry.code).toBe(0);
    expect(retry.err).toEqual([]);
    expect(retry.out).toEqual(createdLines('test_failed'));
    const states = await withClient(world.admin('prb_central'), async (client) => {
      const result = await client.query<{ drive_code: string; state: string }>(
        'select drive_code, state from drive_database order by drive_code',
      );
      return result.rows;
    });
    expect(states).toEqual([
      { drive_code: 'test_creating', state: 'creating' },
      { drive_code: 'test_failed', state: 'ready' },
    ]);
    expect(await world.counts()).toMatchObject({ versionRows: 1, recordEvents: 1 });
  });

  describe('TC-R1-10-57 the output of record shows no secret and no technical detail', () => {
    it('TC-R1-10-57 (a) a server that does not answer gives database_unavailable (ECONNREFUSED)', async () => {
      const password = `${testPassword('down')}@x`;
      const url = `postgres://prb_migrator:${encodeURIComponent(password)}@127.0.0.1:${String(await freePort())}/prb_central`;
      const run = await record(url, await tree());
      expectRefused(run, [password, encodeURIComponent(password)]);
      expect(run.err).toEqual(['database_unavailable (ECONNREFUSED)']);
    });

    it('TC-R1-10-57 (b) a path outside the root gives invalid_file_name', async () => {
      const before = await world.counts();
      const root = await tree();
      const outside = await tree();
      await symlink(join(outside, CODE), join(root, 'test_link'));
      for (const file of ['../../etc/passwd', join(root, 'test_link', 'v1.json')]) {
        const run = await cli(
          ['record', file, '--root', root, '--actor', ACTOR, '--reason', REASON],
          world.migratorUrl,
        );
        expectRefused(run);
        expect(run.err).toEqual(['invalid_file_name']);
      }
      expect(await world.counts()).toEqual(before);
    });

    it('TC-R1-10-57 (c) an unknown option gives the usage text', async () => {
      const before = await world.counts();
      const root = await tree();
      const run = await cli(
        [
          'record',
          configPath(root),
          '--root',
          root,
          '--actor',
          ACTOR,
          '--reason',
          REASON,
          '--force',
        ],
        world.migratorUrl,
      );
      expectRefused(run);
      expect(run.err.some((line) => line.startsWith('usage: drive-config record'))).toBe(true);
      expect(run.err.join('\n')).not.toContain('--force');
      expect(await world.counts()).toEqual(before);
    });

    it('TC-R1-10-57 (d) a server that stops after the drive creation gives database_unavailable', async () => {
      const second = await startConfigWorld();
      const root = await tree([{}, corrigendum()]);
      try {
        await second.stateC();
        const first = await record(second.migratorUrl, root);
        expect(first.code).toBe(0);
        expect(first.out).toEqual(createdLines(CODE));
      } finally {
        await second.stop();
      }
      const run = await record(second.migratorUrl, root, CODE, 2);
      expectRefused(run);
      expect(run.err).toHaveLength(1);
      expect(run.err[0]).toMatch(/^database_unavailable( \([A-Z]+\))?$/);
    }, 180_000);

    it('TC-R1-10-50 (lock key) the lock of the drive statistics (key 7264) does not stop record', async () => {
      await recordFirst();
      const root = await tree([corrigendum()]);
      // The statistics job of @prb/summary holds pg_advisory_xact_lock(7264, hashtext(<drive>)) in
      // its central transaction. The lock of record must have another key.
      const holder = await world.admin('prb_central');
      try {
        await holder.query('begin');
        await holder.query("select pg_advisory_xact_lock(7264, hashtext('kp_cons_2024'))");
        const run = await Promise.race([
          record(world.migratorUrl, root, CODE, 2),
          new Promise<'waits'>((resolve) =>
            setTimeout(() => {
              resolve('waits');
            }, 20_000),
          ),
        ]);
        expect(run).not.toBe('waits');
        if (run !== 'waits') {
          expect(run.code).toBe(0);
          expect(run.out).toEqual(['drive kp_cons_2024 version 2: recorded']);
        }
      } finally {
        await holder.query('rollback');
        await holder.end();
      }
    }, 60_000);

    it('TC-R1-10-57 (d) a connection that ends during the run leaves no half state, and the retry completes', async () => {
      await recordFirst();
      const root = await tree([corrigendum()]);
      const before = await world.counts();
      // The superuser holds the lock of the drive; the run waits for it, then its connection ends.
      const holder = await world.admin('prb_central');
      try {
        await holder.query("select pg_advisory_lock(7265, hashtext('kp_cons_2024'))");
        const pending = record(world.migratorUrl, root, CODE, 2);
        let pid: number | undefined;
        for (let attempt = 0; attempt < 200 && pid === undefined; attempt += 1) {
          const waiting = await holder.query<{ pid: number }>(
            "select pid from pg_stat_activity where usename = 'prb_migrator' and wait_event_type = 'Lock'",
          );
          pid = waiting.rows[0]?.pid;
          if (pid === undefined) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        }
        expect(pid).toBeDefined();
        await holder.query('select pg_terminate_backend($1)', [pid]);
        const run = await pending;
        expectRefused(run);
        expect(run.err).toEqual(['database_unavailable']);
        await holder.query("select pg_advisory_unlock(7265, hashtext('kp_cons_2024'))");
      } finally {
        await holder.end();
      }
      expect(await world.counts()).toEqual(before);

      const retry = await record(world.migratorUrl, root, CODE, 2);
      expect(retry.code).toBe(0);
      expect(retry.out).toEqual(['drive kp_cons_2024 version 2: recorded']);
      expect(await world.counts()).toEqual({
        ...before,
        versionRows: 2,
        versionChanges: before.versionChanges + 1,
        recordEvents: before.recordEvents + 1,
        // The version row and the test set row.
        auditChanges: before.auditChanges + 2,
        auditEvents: before.auditEvents + 1,
      });
    });
  });
});
