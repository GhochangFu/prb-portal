// Tests of `drive-config record` of a configuration with a seat matrix (R1-11, design §8.5 "follows
// the same approval and version rules"): the record, the read back, the audit rows, a repeated, a
// changed and a refused record, and 2 records at the same time. `record` has no code change in
// this item: the tests pin that a seat matrix does not change its rules.
import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { loadDriveConfig } from '@prb/drives';
import type { RunnerReport } from '@prb/drives';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readConfigVersion } from '../src/index.js';
import { seatMatrixView } from '../src/publish-entry.js';
import {
  SEAT_DRIVE,
  SM1_VIEW,
  seatMatrixEdit,
  seatMatrixThirdEdit,
} from '../src/test-support/index.js';
import { runProcess } from './support/cli.js';
import { cli, createdLines, expectSafeOutput, removeTrees, seatTree } from './support/record.js';
import type { RecordRun } from './support/record.js';
import { configPath } from './support/trees.js';
import type { JsonObject } from './support/trees.js';
import { MIGRATOR_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld, Counts } from './support/world.js';

let world: ConfigWorld;
/** The tree with version 2 = SM2. */
let sm2Root: string;

beforeAll(async () => {
  world = await startConfigWorld();
  sm2Root = await seatTree([{ version: 2, edit: seatMatrixEdit }]);
}, 180_000);

afterAll(async () => {
  await removeTrees();
  await world.stop();
});

/** The arguments of `record` of 1 version of kp_si_2023 in a drives root (decision P8). */
function ARGS(root: string, version: number): string[] {
  return [
    'record',
    configPath(root, SEAT_DRIVE, version),
    '--root',
    root,
    '--actor',
    'staff-0001',
    '--reason',
    'R1-11 seat matrix',
  ];
}

function recordVersion(root: string, version: number): Promise<RecordRun> {
  return cli(ARGS(root, version), world.migratorUrl);
}

/** G1: a new state and a record of the committed kp_si_2023 v1 (decision P8). */
async function g1(root: string): Promise<void> {
  await world.stateC();
  const run = await recordVersion(root, 1);
  expect(run.err).toStrictEqual([]);
  expect(run.out).toStrictEqual(createdLines(SEAT_DRIVE));
  expect(run.code).toBe(0);
}

/** The difference of 2 count rows. */
function difference(after: Counts, before: Counts): Counts {
  return Object.fromEntries(
    Object.entries(after).map(([key, value]) => [key, value - before[key as keyof Counts]]),
  ) as unknown as Counts;
}

interface VersionRow {
  content_hash: string;
  content: string;
}

/** The version rows of kp_si_2023 version `version`, as the superuser reads them. */
function versionRows(version: number): Promise<VersionRow[]> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<VersionRow>(
      'select content_hash, content from drive_config_version where drive_code = $1 and version = $2',
      [SEAT_DRIVE, version],
    );
    return result.rows;
  });
}

beforeEach(async () => {
  await g1(sm2Root);
}, 180_000);

describe('drive-config record of a seat matrix', () => {
  it('TC-R1-11-32 a record of SM2 stores the seat matrix and writes the audit rows of each record', async () => {
    const before = await world.counts();
    const run = await recordVersion(sm2Root, 2);
    expect(run.out).toStrictEqual(['drive kp_si_2023 version 2: recorded']);
    expect(run.err).toStrictEqual([]);
    expect(run.code).toBe(0);
    const seatCounts = difference(await world.counts(), before);
    expect(seatCounts).toMatchObject({
      versionRows: 1,
      recordEvents: 1,
      auditEvents: 1,
      versionChanges: 1,
      driveDatabases: 0,
      registryRows: 0,
    });

    // The content hash of the row is the content hash of `check` on the same file.
    const rows = await versionRows(2);
    expect(rows).toHaveLength(1);
    const checked = await cli(
      ['check', configPath(sm2Root, SEAT_DRIVE, 2), '--root', sm2Root],
      null,
    );
    expect(checked.code).toBe(0);
    const report = JSON.parse(checked.stdout()) as RunnerReport;
    expect(rows[0]?.content_hash).toBe(report.contentHash);

    // The read back of the prb_app login is equal to the load of the file.
    const path = configPath(sm2Root, SEAT_DRIVE, 2);
    const file = loadDriveConfig(new Uint8Array(readFileSync(path)), path);
    if (!file.ok) {
      throw new Error('SM2 does not load');
    }
    const app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 2);
    try {
      const read = await readConfigVersion(app, SEAT_DRIVE, 2);
      if (!read.ok) {
        throw new Error('version 2 does not read');
      }
      expect(read.facts.posts).toStrictEqual(file.facts.posts);
      expect(read.facts.seatMatrix).toStrictEqual(file.facts.seatMatrix);
      expect(seatMatrixView(read)).toStrictEqual(SM1_VIEW);
      // Review Focus line 4: the same code points as the file.
      expect(read.facts.posts?.[1]?.names.bn).toBe('লেডি সাব-ইন্সপেক্টর');
    } finally {
      await app.destroy();
    }

    // The audit event of the record.
    const events = await withClient(world.admin('prb_central'), async (client) => {
      const result = await client.query<{
        action: string;
        object_type: string;
        object_id: string;
      }>(
        "select action, object_type, object_id from audit_event where action = 'drive_config.recorded' and object_id = $1",
        ['kp_si_2023/2'],
      );
      return result.rows;
    });
    expect(events).toStrictEqual([
      { action: 'drive_config.recorded', object_type: 'drive_config', object_id: 'kp_si_2023/2' },
    ]);

    // A record of K2 (no seat matrix) in a new G1 writes the same audit rows.
    const k2Root = await seatTree([{ version: 2, edit: () => undefined }]);
    await g1(k2Root);
    const k2Before = await world.counts();
    const k2 = await recordVersion(k2Root, 2);
    expect(k2.out).toStrictEqual(['drive kp_si_2023 version 2: recorded']);
    expect(difference(await world.counts(), k2Before)).toStrictEqual(seatCounts);
  });

  it('TC-R1-11-33 a repeated record is already recorded; a changed version 2 is a version conflict', async () => {
    const first = await recordVersion(sm2Root, 2);
    expect(first.out).toStrictEqual(['drive kp_si_2023 version 2: recorded']);
    const [stored] = await versionRows(2);

    // (a) The same record again.
    const before = await world.counts();
    const again = await recordVersion(sm2Root, 2);
    expect(again.out).toStrictEqual(['drive kp_si_2023 version 2: already recorded']);
    expect(again.code).toBe(0);
    expect(await world.counts()).toStrictEqual(before);

    // (b) SM3 values as version 2 in a second tree.
    const third = await seatTree([{ version: 2, edit: seatMatrixThirdEdit }]);
    const conflict = await recordVersion(third, 2);
    expect(conflict.err).toStrictEqual(['drive kp_si_2023 version 2: version_conflict']);
    expect(conflict.code).toBe(1);
    expect(await versionRows(2)).toStrictEqual([stored]);
    expect(await world.counts()).toStrictEqual(before);
  });

  it('TC-R1-11-34 a record of SM2 with a wrong seat total is refused and writes no row', async () => {
    const root = await seatTree([{ version: 2, edit: seatMatrixEdit }]);
    const path = configPath(root, SEAT_DRIVE, 2);
    // The edited file does not load, so it is written after the parse (editedVersionFiles throws).
    const config = JSON.parse(await readFile(path, 'utf8')) as JsonObject;
    const posts = (config.seatMatrix as { posts: { vertical: Record<string, JsonObject> }[] })
      .posts;
    const ur = posts[0]?.vertical.UR;
    if (ur === undefined) {
      throw new Error('no si cell UR');
    }
    ur.seats = 41;
    await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);

    const before = await world.counts();
    const run = await recordVersion(root, 2);
    expect(run.err).toStrictEqual(['seatMatrix.posts[0].vertical: seat_total_mismatch']);
    expect(run.code).toBe(1);
    expect(await versionRows(2)).toStrictEqual([]);
    expect(await world.counts()).toStrictEqual(before);
    expectSafeOutput(run, [MIGRATOR_PASSWORD]);
    for (const line of [...run.out, ...run.err]) {
      expect(line).not.toContain('41');
      expect(line).not.toContain('Sub-Inspector');
    }
  });

  it('TC-R1-11-35 2 records of SM2 at the same time give 1 row and 1 audit event', async () => {
    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    for (let run = 0; run < 5; run += 1) {
      if (run > 0) {
        await g1(sm2Root);
      }
      const results = await Promise.all([
        runProcess(ARGS(sm2Root, 2), env),
        runProcess(ARGS(sm2Root, 2), env),
      ]);
      expect(results.map((result) => result.code)).toStrictEqual([0, 0]);
      const outputs = results
        .map((result) => result.stdout.split('\n').filter((line) => line !== ''))
        .sort((left, right) => (left.join() < right.join() ? -1 : 1));
      expect(outputs, `run ${String(run)}`).toStrictEqual([
        ['drive kp_si_2023 version 2: already recorded'],
        ['drive kp_si_2023 version 2: recorded'],
      ]);
      expect(await versionRows(2)).toHaveLength(1);
      const events = await withClient(world.admin('prb_central'), async (client) => {
        const result = await client.query<{ count: number }>(
          "select count(*)::int as count from audit_event where action = 'drive_config.recorded' and object_id = $1",
          ['kp_si_2023/2'],
        );
        return result.rows[0]?.count;
      });
      expect(events).toBe(1);
    }
  }, 600_000);
});
