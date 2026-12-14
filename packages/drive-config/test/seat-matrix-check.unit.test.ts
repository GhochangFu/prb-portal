// Tests of `drive-config check` and of the loader step of `drive-config record` for a drive file
// with a seat matrix (R1-11). No database: `record` stops at the loader, before the settings.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunnerReport } from '@prb/drives';
import { afterAll, describe, expect, it } from 'vitest';
import { runDriveConfigCli } from '../src/index.js';
import { SEAT_DRIVE, SM1_REPORT, seatMatrixEdit } from '../src/test-support/index.js';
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
  const root = await mkdtemp(join(tmpdir(), 'prb-seats-'));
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

/** `drive-config record` of the file with no MIGRATION_DATABASE_URL. */
function recordWithoutSettings(root: string) {
  return cli(
    [
      'record',
      configPath(root, SEAT_DRIVE),
      '--root',
      root,
      '--actor',
      'staff-0001',
      '--reason',
      'R1-11 seat matrix',
    ],
    null,
  );
}

function reportOf(run: CheckRun): RunnerReport {
  return JSON.parse(run.stdout()) as RunnerReport;
}

/** A change of the seat matrix of SM1 at a path of `seatMatrix.posts[0].vertical` or `posts`. */
function sm1With(change: (config: JsonObject) => void): (config: JsonObject) => void {
  return (config) => {
    seatMatrixEdit(config);
    change(config);
  };
}

type Cells = Record<string, JsonObject & { horizontal?: JsonObject; byGender?: JsonObject }>;

function cellsOf(config: JsonObject, entry: number): Cells {
  const posts = (config.seatMatrix as { posts: { vertical: Cells }[] }).posts;
  const vertical = posts[entry]?.vertical;
  if (vertical === undefined) {
    throw new Error(`no entry ${String(entry)}`);
  }
  return vertical;
}

function cell(config: JsonObject, entry: number, category: string): JsonObject {
  const found = cellsOf(config, entry)[category];
  if (found === undefined) {
    throw new Error(`no cell ${category}`);
  }
  return found;
}

/** No line holds a stack trace or an error name (design §16). */
function expectNoTechnicalDetail(lines: readonly string[]): void {
  for (const line of lines) {
    expect(line).not.toMatch(/\bat \S*[/\\]/);
    expect(line).not.toContain('Error:');
  }
}

describe('TC-R1-11-25 (command) check gives the totals of the seat matrix', () => {
  it('TC-R1-11-25 (command) check of SM1 passes and its report has the seat matrix', async () => {
    const run = await check(await seatTree(seatMatrixEdit));
    expect(run.err).toStrictEqual([]);
    expect(run.code).toBe(0);
    expect(reportOf(run).seatMatrix).toStrictEqual(SM1_REPORT);
  });
});

describe('TC-R1-11-23 (command) all errors in 1 run', () => {
  it('TC-R1-11-23 (command) check and record give the 5 errors in the sorted order', async () => {
    const root = await seatTree(
      sm1With((config) => {
        (config.posts as JsonObject[])[1] = {
          ...(config.posts as JsonObject[])[1],
          total: '20',
        };
        (cell(config, 0, 'SC').horizontal as JsonObject).cv = 23;
        (cell(config, 0, 'UR').horizontal as JsonObject).ncc = 1;
        cell(config, 1, 'EWS').byGender = { F: 2 };
      }),
    );
    const expected: [string, string][] = [
      ['posts[1].total', 'invalid_value'],
      ['seatMatrix.posts[0].vertical.SC', 'horizontal_sum_above_vertical'],
      ['seatMatrix.posts[0].vertical.SC.horizontal.cv', 'horizontal_above_vertical'],
      ['seatMatrix.posts[0].vertical.UR.horizontal.ncc', 'unknown_horizontal_kind'],
      ['seatMatrix.posts[1].vertical.EWS.byGender', 'gender_split_mismatch'],
    ];
    const run = await check(root);
    expect(run.code).toBe(2);
    expect(run.err).toStrictEqual([]);
    const report = reportOf(run);
    expect(report.status).toBe('invalid_config');
    expect(report.errors.map((error) => [error.path, error.code])).toStrictEqual(expected);
    const recorded = await recordWithoutSettings(root);
    expect(recorded.code).toBe(1);
    expect(recorded.err).toStrictEqual(expected.map(([path, code]) => `${path}: ${code}`));
  });
});

describe('TC-R1-11-28 (command) a seat error shows no technical detail', () => {
  it('TC-R1-11-28 (command) check and record of SM1 with si UR seats 41', async () => {
    const root = await seatTree(
      sm1With((config) => {
        cell(config, 0, 'UR').seats = 41;
      }),
    );
    const run = await check(root);
    expect(run.code).toBe(2);
    const report = reportOf(run);
    expect(report.errors).toStrictEqual([
      {
        path: 'seatMatrix.posts[0].vertical',
        code: 'seat_total_mismatch',
        params: { expected: 100, actual: 101 },
      },
    ]);
    expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
    const recorded = await recordWithoutSettings(root);
    expect(recorded.code).toBe(1);
    expect(recorded.err).toStrictEqual(['seatMatrix.posts[0].vertical: seat_total_mismatch']);
    const lines = [...run.out, ...run.err, ...recorded.out, ...recorded.err];
    expectNoTechnicalDetail(lines);
    for (const line of lines) {
      expect(line).not.toContain('41');
    }
  });
});
