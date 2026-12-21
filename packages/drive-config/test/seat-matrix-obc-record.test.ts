// Tests of `drive-config record` of a configuration with a single-form seat matrix (R1-89, design
// §8.5 "follows the same approval and version rules"): the record, the read back, the audit rows,
// a refused, a repeated and a conflicting record. `record` has no code change in this item: the
// tests pin that the single OBC form does not change its rules.
import { readFile, writeFile } from 'node:fs/promises';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import type { RunnerReport } from '@prb/drives';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readConfigVersion } from '../src/index.js';
import { seatMatrixView } from '../src/publish-entry.js';
import {
  SEAT_DRIVE,
  SO1_VIEW,
  categoryPickListEdit,
  seatMatrixEdit,
  seatSingleObcEdit,
} from '../src/test-support/index.js';
import { cli, createdLines, expectSafeOutput, removeTrees, seatTree } from './support/record.js';
import type { RecordRun } from './support/record.js';
import { configPath } from './support/trees.js';
import type { JsonObject } from './support/trees.js';
import { MIGRATOR_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld, Counts } from './support/world.js';

let world: ConfigWorld;
/** The tree with version 2 = SO2. */
let so2Root: string;

beforeAll(async () => {
  world = await startConfigWorld();
  so2Root = await seatTree([{ version: 2, edit: seatSingleObcEdit }]);
}, 180_000);

afterAll(async () => {
  await removeTrees();
  await world.stop();
});

/** The arguments of `record` of 1 version of kp_si_2023 in a drives root. */
function ARGS(root: string, version: number): string[] {
  return [
    'record',
    configPath(root, SEAT_DRIVE, version),
    '--root',
    root,
    '--actor',
    'staff-0001',
    '--reason',
    'R1-89 single OBC',
  ];
}

function recordVersion(root: string, version: number): Promise<RecordRun> {
  return cli(ARGS(root, version), world.migratorUrl);
}

/** G1: a new state and a record of the committed kp_si_2023 v1. */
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

/** The `si` entry of the seat matrix of a parsed configuration. */
function siVertical(config: JsonObject): Record<string, JsonObject> {
  const posts = (config.seatMatrix as { posts: { vertical: Record<string, JsonObject> }[] }).posts;
  const vertical = posts[0]?.vertical;
  if (vertical === undefined) {
    throw new Error('the seat matrix has no si entry');
  }
  return vertical;
}

beforeEach(async () => {
  await g1(so2Root);
}, 180_000);

describe('drive-config record of a single-form seat matrix', () => {
  it('TC-R1-89-24 a record of SO2 stores the single-form seat matrix and writes the audit rows of each record', async () => {
    const before = await world.counts();
    const run = await recordVersion(so2Root, 2);
    expect(run.out).toStrictEqual(['drive kp_si_2023 version 2: recorded']);
    expect(run.err).toStrictEqual([]);
    expect(run.code).toBe(0);
    const so2Counts = difference(await world.counts(), before);
    expect(so2Counts).toMatchObject({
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
      ['check', configPath(so2Root, SEAT_DRIVE, 2), '--root', so2Root],
      null,
    );
    expect(checked.code).toBe(0);
    const report = JSON.parse(checked.stdout()) as RunnerReport;
    expect(rows[0]?.content_hash).toBe(report.contentHash);

    // The read back of the prb_app login.
    const app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 2);
    try {
      const read = await readConfigVersion(app, SEAT_DRIVE, 2);
      if (!read.ok) {
        throw new Error('version 2 does not read');
      }
      expect(seatMatrixView(read)).toStrictEqual(SO1_VIEW);
      // Review Focus line 4: the same code points as the file.
      expect(read.facts.posts?.[0]?.names.bn).toBe('সাব-ইন্সপেক্টর');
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

    // A record of SM2 (the split form) in a new G1 writes the same audit rows.
    const sm2Root = await seatTree([{ version: 2, edit: seatMatrixEdit }]);
    await g1(sm2Root);
    const sm2Before = await world.counts();
    const sm2 = await recordVersion(sm2Root, 2);
    expect(sm2.out).toStrictEqual(['drive kp_si_2023 version 2: recorded']);
    expect(difference(await world.counts(), sm2Before)).toStrictEqual(so2Counts);
  });

  it.each([
    [
      'a',
      (config: JsonObject) => {
        categoryPickListEdit(['G', 'A', 'B', 'C', 'T'])(config);
      },
      'seatMatrix: seat_obc_form_mismatch',
    ],
    [
      'b',
      (config: JsonObject) => {
        siVertical(config)['OBC-A'] = { seats: 10 };
      },
      'seatMatrix.posts[0].vertical: seat_obc_form_mixed',
    ],
  ] as const)(
    'TC-R1-89-25 (%s) a refused single-form file writes no row',
    async (_name, change, error) => {
      const root = await seatTree([{ version: 2, edit: seatSingleObcEdit }]);
      const path = configPath(root, SEAT_DRIVE, 2);
      // The changed file does not load, so it is written after the parse (editedVersionFiles
      // throws), as TC-R1-11-34 does.
      const config = JSON.parse(await readFile(path, 'utf8')) as JsonObject;
      change(config);
      await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);

      const before = await world.counts();
      const run = await recordVersion(root, 2);
      expect(run.err).toStrictEqual([error]);
      expect(run.code).toBe(1);
      expect(await versionRows(2)).toStrictEqual([]);
      expect(await world.counts()).toStrictEqual(before);
      expectSafeOutput(run, [MIGRATOR_PASSWORD]);
      for (const line of [...run.out, ...run.err]) {
        expect(line).not.toContain('Sub-Inspector');
        expect(line).not.toContain('"seats"');
      }
    },
  );

  it('TC-R1-89-26 a repeated record is already recorded; a split-form version 2 is a version conflict', async () => {
    const first = await recordVersion(so2Root, 2);
    expect(first.out).toStrictEqual(['drive kp_si_2023 version 2: recorded']);
    const [stored] = await versionRows(2);
    if (stored === undefined) {
      throw new Error('version 2 is not stored');
    }

    // (a) The same record again.
    const before = await world.counts();
    const again = await recordVersion(so2Root, 2);
    expect(again.out).toStrictEqual(['drive kp_si_2023 version 2: already recorded']);
    expect(again.code).toBe(0);
    expect(await world.counts()).toStrictEqual(before);

    // (b) SM2 (the split form) as version 2 in a second tree.
    const split = await seatTree([{ version: 2, edit: seatMatrixEdit }]);
    const conflict = await recordVersion(split, 2);
    expect(conflict.err).toStrictEqual(['drive kp_si_2023 version 2: version_conflict']);
    expect(conflict.code).toBe(1);
    expect(await versionRows(2)).toStrictEqual([stored]);
    // A key of the matrix (`"OBC":`), not the label "OBC-A" of the pick-list option.
    expect(stored.content).toContain('"OBC":');
    expect(stored.content).not.toContain('"OBC-A":');
    expect(await world.counts()).toStrictEqual(before);
  });
});
