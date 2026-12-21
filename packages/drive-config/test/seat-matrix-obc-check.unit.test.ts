// Tests of `drive-config check` and of the loader step of `drive-config record` for a drive file
// with the single OBC form of the seat matrix (R1-89). No database: `record` stops at the loader.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunnerReport } from '@prb/drives';
import { afterAll, describe, expect, it } from 'vitest';
import { runDriveConfigCli } from '../src/index.js';
import {
  SEAT_DRIVE,
  SO1_REPORT,
  categoryPickListEdit,
  seatMixedObcEdit,
  seatSingleObcEdit,
  singleObcCandidatesEdit,
} from '../src/test-support/index.js';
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
 * A new drives root with the folder `kp_si_2023`: the committed `v1.json` with a change, the
 * committed `v1.candidates.json` with `candidatesEdit` and a copy of the committed `open-points.json`.
 */
async function seatTree(
  edit: (config: JsonObject) => void,
  candidatesEdit: (file: JsonObject) => void = () => undefined,
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'prb-seats-obc-'));
  roots.push(root);
  const folder = join(root, SEAT_DRIVE);
  await mkdir(folder);
  const config = JSON.parse(
    await readFile(join(REPO_DRIVES_ROOT, SEAT_DRIVE, 'v1.json'), 'utf8'),
  ) as JsonObject;
  edit(config);
  await writeFile(join(folder, 'v1.json'), `${JSON.stringify(config, null, 2)}\n`);
  const candidates = JSON.parse(
    await readFile(join(REPO_DRIVES_ROOT, SEAT_DRIVE, 'v1.candidates.json'), 'utf8'),
  ) as JsonObject;
  candidatesEdit(candidates);
  await writeFile(join(folder, 'v1.candidates.json'), `${JSON.stringify(candidates, null, 2)}\n`);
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
      'R1-89 single OBC',
    ],
    null,
  );
}

/** No line holds a stack trace or an error name (design §16). */
function expectNoTechnicalDetail(lines: readonly string[]): void {
  for (const line of lines) {
    expect(line).not.toMatch(/\bat \S*[/\\]/);
    expect(line).not.toContain('Error:');
  }
}

function reportOf(run: CheckRun): RunnerReport {
  return JSON.parse(run.stdout()) as RunnerReport;
}

describe('TC-R1-89-02 (command) check gives the totals of the single form', () => {
  it('TC-R1-89-02 (command) check of SO1 passes and its report has the single-form seat matrix', async () => {
    const run = await check(await seatTree(seatSingleObcEdit, singleObcCandidatesEdit));
    expect(run.err).toStrictEqual([]);
    expect(run.code).toBe(0);
    expect(reportOf(run).seatMatrix).toStrictEqual(SO1_REPORT);
    expect(run.stdout()).not.toContain('OBC-A');
  });
});

describe('TC-R1-89-15 the form errors in check and record', () => {
  /** The lines of the 2 runs show no technical detail, no post name and no seat number. */
  function expectClean(lines: readonly string[]): void {
    expectNoTechnicalDetail(lines);
    for (const line of lines) {
      expect(line).not.toContain('Sub-Inspector');
      expect(line).not.toContain('"seats"');
    }
  }

  it('TC-R1-89-15 (refused) check and record of SO1 with the pick-list PL-ALL show no technical detail', async () => {
    // Owner answer Q4 of #118: a single-form drive has no option A or B.
    const root = await seatTree((config) => {
      seatSingleObcEdit(config);
      categoryPickListEdit(['G', 'A', 'B', 'O', 'C', 'T'])(config);
    });
    const run = await check(root);
    expect(run.code).toBe(2);
    expect(run.err).toStrictEqual([]);
    const report = reportOf(run);
    expect(report.status).toBe('invalid_config');
    expect(report.errors).toStrictEqual([
      { path: 'seatMatrix', code: 'seat_obc_option_refused', params: { options: ['A', 'B'] } },
    ]);
    expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
    const recorded = await recordWithoutSettings(root);
    expect(recorded.code).toBe(1);
    expect(recorded.err).toStrictEqual(['seatMatrix: seat_obc_option_refused']);
    expectClean([...run.out, ...run.err, ...recorded.out, ...recorded.err]);
  });

  it('TC-R1-89-15 (mismatch) check and record of SO1 with the pick-list PL-AB show no technical detail', async () => {
    const root = await seatTree((config) => {
      seatSingleObcEdit(config);
      categoryPickListEdit(['G', 'A', 'B', 'C', 'T'])(config);
    });
    const run = await check(root);
    expect(run.code).toBe(2);
    expect(run.err).toStrictEqual([]);
    const report = reportOf(run);
    expect(report.status).toBe('invalid_config');
    expect(report.errors).toStrictEqual([
      { path: 'seatMatrix', code: 'seat_obc_form_mismatch', params: { options: ['O'] } },
    ]);
    expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
    const recorded = await recordWithoutSettings(root);
    expect(recorded.code).toBe(1);
    expect(recorded.err).toStrictEqual(['seatMatrix: seat_obc_form_mismatch']);
    expectClean([...run.out, ...run.err, ...recorded.out, ...recorded.err]);
  });

  it('TC-R1-89-15 (mixed) check and record of SO1 with OBC and OBC-A in the si entry', async () => {
    const root = await seatTree(seatMixedObcEdit);
    const run = await check(root);
    expect(run.code).toBe(2);
    const report = reportOf(run);
    expect(report.errors).toStrictEqual([
      { path: 'seatMatrix.posts[0].vertical', code: 'seat_obc_form_mixed', params: {} },
    ]);
    expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
    const recorded = await recordWithoutSettings(root);
    expect(recorded.code).toBe(1);
    expect(recorded.err).toStrictEqual(['seatMatrix.posts[0].vertical: seat_obc_form_mixed']);
    expectClean([...run.out, ...run.err, ...recorded.out, ...recorded.err]);
  });
});
