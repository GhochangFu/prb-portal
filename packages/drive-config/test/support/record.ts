// Helpers of the tests of `drive-config record`: a run of the command in the test process, the
// test trees of the record tests and the checks of the output lines (design §16).
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { runDriveConfigCli } from '../../src/index.js';
import { recordIo } from './cli.js';
import type { RecordedIo } from './cli.js';
import { editedVersionFiles } from '../../src/test-support/versions.js';
import { SEAT_DRIVE } from '../../src/test-support/seat-matrix.js';
import { CODE, REPO_DRIVES_ROOT, configPath, makeTree } from './trees.js';
import type { JsonObject, TreeDrive } from './trees.js';

// The builders of the test versions moved to the subpath `@prb/drive-config/test-support` (R1-29).
export {
  FULL_FEE_16000,
  corrigendum,
  sampleWithFee,
  setFullFee,
  thirdVersion,
} from '../../src/test-support/versions.js';

export const ACTOR = 'staff-0001';
export const REASON = 'R1-10 test';

export interface RecordRun extends RecordedIo {
  code: number;
}

/** The drives roots of a test file; `removeTrees` removes them. */
const roots: string[] = [];

/** A new drives root; `removeTrees` removes it. */
export async function tree(
  drives: readonly TreeDrive[] = [{}],
  openPoints: readonly unknown[] | null = null,
): Promise<string> {
  const root = await makeTree(drives, openPoints);
  roots.push(root);
  return root;
}

/**
 * A new drives root for the seat matrix tests (R1-11); `removeTrees` removes it. It has copies of
 * the committed `kp_si_2023/v1.json`, `kp_si_2023/v1.candidates.json` and `open-points.json`, and
 * for each entry the files `v<n>.json` and `v<n>.candidates.json` of `editedVersionFiles` (the
 * committed `v1` as version `n` with the change).
 */
export async function seatTree(
  versions: readonly { version: number; edit: (config: JsonObject) => void }[],
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'prb-seats-'));
  roots.push(root);
  const folder = join(root, SEAT_DRIVE);
  await mkdir(folder);
  for (const name of ['v1.json', 'v1.candidates.json']) {
    await copyFile(join(REPO_DRIVES_ROOT, SEAT_DRIVE, name), join(folder, name));
  }
  await copyFile(join(REPO_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
  for (const { version, edit } of versions) {
    const files = editedVersionFiles({
      root: REPO_DRIVES_ROOT,
      driveCode: SEAT_DRIVE,
      version,
      edit,
    });
    if (files.candidates === null) {
      throw new Error('the edited version has no candidate file');
    }
    await writeFile(join(folder, `v${String(version)}.json`), files.config);
    await writeFile(join(folder, `v${String(version)}.candidates.json`), files.candidates);
  }
  return root;
}

export async function removeTrees(): Promise<void> {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * Runs `drive-config <argv>` in the test process with only MIGRATION_DATABASE_URL set (`null`: no
 * setting at all).
 */
export async function cli(argv: readonly string[], url: string | null): Promise<RecordRun> {
  const recorded = recordIo();
  const env = url === null ? {} : { MIGRATION_DATABASE_URL: url };
  const code = await runDriveConfigCli(argv, env, recorded.io);
  return { ...recorded, code };
}

/**
 * `drive-config record <root>/<code>/v<version>.json --root <root> --actor staff-0001 --reason
 * 'R1-10 test'`.
 */
export function record(
  url: string | null,
  root: string,
  code = CODE,
  version = 1,
): Promise<RecordRun> {
  return cli(
    [
      'record',
      configPath(root, code, version),
      '--root',
      root,
      '--actor',
      ACTOR,
      '--reason',
      REASON,
    ],
    url,
  );
}

/** The 2 lines of a first record of a new drive. */
export function createdLines(code: string, version = 1): string[] {
  return [
    `drive ${code}: created (prb_drive_${code})`,
    `drive ${code} version ${String(version)}: recorded`,
  ];
}

/**
 * No output line holds a secret, a connection text, a stack line or an SQL text (design §16,
 * TC-R1-10-57).
 */
export function expectSafeOutput(run: RecordedIo, secrets: readonly string[]): void {
  for (const line of [...run.out, ...run.err]) {
    for (const secret of secrets) {
      expect(line).not.toContain(secret);
    }
    expect(line).not.toContain('postgres://');
    expect(line).not.toContain('postgresql://');
    expect(line).not.toMatch(/\bat \S*[/\\]/);
    expect(line).not.toContain('Error:');
    expect(line.toLowerCase()).not.toContain('select ');
    expect(line.toLowerCase()).not.toContain('insert ');
  }
}

/** The same JSON value with the keys of each object in the reverse order. */
function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(reverseKeys);
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).reverse();
    return Object.fromEntries(entries.map(([key, item]) => [key, reverseKeys(item)]));
  }
  return value;
}

/** A text of the same JSON value with other white space and another key order. */
export function reformatted(text: string): string {
  return `${JSON.stringify(reverseKeys(JSON.parse(text)), null, '\t')}\n\n`;
}

/** A free TCP port of the host with no server. */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}
