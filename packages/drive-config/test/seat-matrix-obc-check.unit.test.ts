// Tests of `drive-config check` and of the loader step of `drive-config record` for a drive file
// with the single OBC form of the seat matrix (R1-89). No database: `record` stops at the loader.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunnerReport } from '@prb/drives';
import { afterAll, describe, expect, it } from 'vitest';
import { runDriveConfigCli } from '../src/index.js';
import { SEAT_DRIVE, SO1_REPORT, seatSingleObcEdit } from '../src/test-support/index.js';
import { recordIo } from './support/cli.js';
import type { RecordedIo } from './support/cli.js';
import { cli } from './support/record.js';
import { REPO_DRIVES_ROOT, configPath } from './support/trees.js';
import type { JsonObject } from './support/trees.js';

const roots: string[] = [];

afterAll(async () => {
  for (const root of roots) {
    await rm(root, { recursive: true, force: true });
  }
});

/**
 * A new drives root with the folder `kp_si_2023`: the committed `v1.json` with a change, a copy of
 * the committed `v1.candidates.json` and a copy of the committed `open-points.json`.
 */
async function seatTree(edit: (config: JsonObject) => void): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'prb-seats-obc-'));
  roots.push(root);
  const folder = join(root, SEAT_DRIVE);
  await mkdir(folder);
  const config = JSON.parse(
    await readFile(join(REPO_DRIVES_ROOT, SEAT_DRIVE, 'v1.json'), 'utf8'),
  ) as JsonObject;
  edit(config);
  await writeFile(join(folder, 'v1.json'), `${JSON.stringify(config, null, 2)}\n`);
  await copyFile(
    join(REPO_DRIVES_ROOT, SEAT_DRIVE, 'v1.candidates.json'),
    join(folder, 'v1.candidates.json'),
  );
  await copyFile(join(REPO_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
  return root;
}

interface CheckRun extends RecordedIo {
  code: number;
}

/** `drive-config check <root>/kp_si_2023/v1.json --root <root>`. */
async function check(root: string): Promise<CheckRun> {
  const recorded = recordIo();
  const code = await runDriveConfigCli(
    ['check', configPath(root, SEAT_DRIVE), '--root', root],
    {},
    recorded.io,
  );
  return { ...recorded, code };
}

function reportOf(run: CheckRun): RunnerReport {
  return JSON.parse(run.stdout()) as RunnerReport;
}

describe('TC-R1-89-02 (command) check gives the totals of the single form', () => {
  it('TC-R1-89-02 (command) check of SO1 passes and its report has the single-form seat matrix', async () => {
    const run = await check(await seatTree(seatSingleObcEdit));
    expect(run.err).toStrictEqual([]);
    expect(run.code).toBe(0);
    expect(reportOf(run).seatMatrix).toStrictEqual(SO1_REPORT);
    expect(run.stdout()).not.toContain('OBC-A');
  });
});
