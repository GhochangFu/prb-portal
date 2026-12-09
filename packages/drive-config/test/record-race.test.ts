// 2 `drive-config record` processes at the same time (a double submit and 2 changes of 1 drive):
// the advisory lock of the drive serialises them, so each case gives exactly 1 row and 1 set of
// audit rows. Each test runs 20 times, each time on a new state.
import { readFileSync } from 'node:fs';
import { loadDriveConfig } from '@prb/drives';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runProcess } from './support/cli.js';
import type { ProcessResult } from './support/cli.js';
import {
  ACTOR,
  REASON,
  corrigendum,
  createdLines,
  record,
  removeTrees,
  sampleWithFee,
  setFullFee,
  FULL_FEE_16000,
  thirdVersion,
  tree,
} from './support/record.js';
import { CODE, configPath } from './support/trees.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

/** The number of runs of each test. */
const RUNS = 20;

let world: ConfigWorld;

beforeAll(async () => {
  world = await startConfigWorld();
}, 180_000);

afterAll(async () => {
  await removeTrees();
  await world.stop();
});

/** The arguments of `record` of 1 version of exam 32 in a drives root. */
function recordArgs(root: string, version: number): string[] {
  return [
    'record',
    configPath(root, CODE, version),
    '--root',
    root,
    '--actor',
    ACTOR,
    '--reason',
    REASON,
  ];
}

/**
 * Starts 2 processes: both `execFile` calls start before the first `await` (the barrier).
 */
function together(first: string[], second: string[]): Promise<[ProcessResult, ProcessResult]> {
  const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
  return Promise.all([runProcess(first, env), runProcess(second, env)]);
}

function lines(text: string): string[] {
  return text.split('\n').filter((line) => line !== '');
}

interface VersionRow {
  version: number;
  content_hash: string;
}

/** The version rows of kp_cons_2024, the drive state and the audit rows of each version. */
function stateOf(): Promise<{
  versions: VersionRow[];
  states: string[];
  changes: { version: number; operation: string }[];
  events: { object_id: string; content_hash: string }[];
}> {
  return withClient(world.admin('prb_central'), async (client) => {
    const versions = await client.query<VersionRow>(
      'select version, content_hash from drive_config_version where drive_code = $1 order by version',
      [CODE],
    );
    const states = await client.query<{ state: string }>(
      'select state from drive_database where drive_code = $1',
      [CODE],
    );
    const changes = await client.query<{ version: number; operation: string }>(
      "select (row_key ->> 'version')::int as version, operation from audit_change where table_name = 'drive_config_version' order by id",
    );
    const events = await client.query<{ object_id: string; content_hash: string }>(
      "select object_id, new_value ->> 'contentHash' as content_hash from audit_event where action = 'drive_config.recorded' order by id",
    );
    return {
      versions: versions.rows,
      states: states.rows.map((row) => row.state),
      changes: changes.rows,
      events: events.rows,
    };
  });
}

/** A new state with version 1 of exam 32 recorded from `root` (the state after TC-R1-10-38). */
async function withFirstVersion(root: string): Promise<void> {
  await world.stateC();
  const run = await record(world.migratorUrl, root);
  expect(run.out).toEqual(createdLines(CODE));
}

describe('drive-config record at the same time', () => {
  it('TC-R1-10-50 2 record commands at the same time on a new drive', async () => {
    const root = await tree();
    for (let run = 0; run < RUNS; run += 1) {
      await world.stateC();
      const results = await together(recordArgs(root, 1), recordArgs(root, 1));
      const counts = await world.counts();
      expect(counts, `run ${String(run)}`).toMatchObject({
        driveDatabases: 1,
        registryRows: 1,
        versionRows: 1,
        versionChanges: 1,
        recordEvents: 1,
      });
      const state = await stateOf();
      expect(state.states).toEqual(['ready']);
      expect(state.changes).toEqual([{ version: 1, operation: 'INSERT' }]);
      const outputs = results
        .map((result) => ({
          code: result.code,
          out: lines(result.stdout),
          err: lines(result.stderr),
        }))
        .sort((a, b) => b.out.length - a.out.length);
      expect(outputs, `run ${String(run)}`).toEqual([
        { code: 0, out: createdLines(CODE), err: [] },
        { code: 0, out: ['drive kp_cons_2024 version 1: already recorded'], err: [] },
      ]);
    }
  }, 600_000);

  it('TC-R1-10-51 2 different contents for version 2 at the same time', async () => {
    // 2 drives roots with the same v1 and a different v2 (closesAt 30 or 31 March 2024).
    const closing30 = await tree([
      {},
      {
        version: 2,
        edit: (config) => {
          config.closesAt = '2024-03-30T23:59:59+05:30';
          setFullFee(config, 16000);
        },
        candidates: [sampleWithFee(FULL_FEE_16000)],
      },
    ]);
    const closing31 = await tree([{}, corrigendum()]);
    for (let run = 0; run < RUNS; run += 1) {
      await withFirstVersion(closing30);
      const results = await together(recordArgs(closing30, 2), recordArgs(closing31, 2));
      const state = await stateOf();
      const winners = results.filter((result) => result.code === 0);
      const losers = results.filter((result) => result.code !== 0);
      expect(winners, `run ${String(run)}`).toHaveLength(1);
      expect(lines(winners[0]?.stdout ?? '')).toEqual(['drive kp_cons_2024 version 2: recorded']);
      expect(losers.map((result) => [result.code, lines(result.stderr)])).toEqual([
        [1, ['drive kp_cons_2024 version 2: version_conflict']],
      ]);
      expect(lines(losers[0]?.stdout ?? '')).toEqual([]);

      // The row of version 2 has the hash of the process with exit code 0.
      const winnerRoot = results[0].code === 0 ? closing30 : closing31;
      const hash = expectedHash(winnerRoot);
      expect(state.versions.map((row) => row.version)).toEqual([1, 2]);
      expect(state.versions[1]?.content_hash).toBe(hash);
      expect(state.changes.filter((change) => change.version === 2)).toEqual([
        { version: 2, operation: 'INSERT' },
      ]);
      expect(state.events.filter((event) => event.object_id === 'kp_cons_2024/2')).toEqual([
        { object_id: 'kp_cons_2024/2', content_hash: hash },
      ]);
    }
  }, 600_000);

  it('TC-R1-10-52 versions 2 and 3 at the same time', async () => {
    const root = await tree([{}, corrigendum(), thirdVersion()]);
    for (let run = 0; run < RUNS; run += 1) {
      await withFirstVersion(root);
      const [second, third] = await together(recordArgs(root, 2), recordArgs(root, 3));
      expect(second.code, `run ${String(run)}`).toBe(0);
      expect(lines(second.stdout)).toEqual(['drive kp_cons_2024 version 2: recorded']);
      expect(lines(second.stderr)).toEqual([]);
      const state = await stateOf();
      if (third.code === 0) {
        expect(lines(third.stdout)).toEqual(['drive kp_cons_2024 version 3: recorded']);
        expect(state.versions.map((row) => row.version)).toEqual([1, 2, 3]);
      } else {
        expect(third.code).toBe(1);
        expect(lines(third.stderr)).toEqual([
          'drive kp_cons_2024 version 3: version_gap (expected 2)',
        ]);
        expect(state.versions.map((row) => row.version)).toEqual([1, 2]);
      }
      // Never a row for version 3 without a row for version 2.
      expect(state.versions.map((row) => row.version)).toContain(2);
      expect(state.changes.filter((change) => change.version === 2)).toHaveLength(1);
    }
  }, 600_000);
});

/** The content hash of version 2 of a drives root. */
function expectedHash(root: string): string {
  const path = configPath(root, CODE, 2);
  const result = loadDriveConfig(new Uint8Array(readFileSync(path)), path);
  if (!result.ok) {
    throw new Error('the test configuration does not load');
  }
  return result.contentHash;
}
