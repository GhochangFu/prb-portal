// Helpers of the tests of `drive-config record`: a run of the command in the test process, the
// test trees of the record tests and the checks of the output lines (design §16).
import { rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { expect } from 'vitest';
import { runDriveConfigCli } from '../../src/index.js';
import { recordIo } from './cli.js';
import type { RecordedIo } from './cli.js';
import { CODE, configPath, makeTree, sample32 } from './trees.js';
import type { JsonObject, TreeDrive } from './trees.js';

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

/** The fee of the row `fee_full` with an application fee of 16000 paise (TC-R1-10-21). */
export const FULL_FEE_16000 = { rowId: 'fee_full', online: 18000, esahaj: 20300 };

/** Sets the application fee of the row `fee_full` (rows[1]) of a configuration. */
export function setFullFee(config: JsonObject, paise: number): void {
  const fee = (config.rules as JsonObject).fee as JsonObject;
  const row = (fee.rows as JsonObject[])[1];
  if (row?.id !== 'fee_full') {
    throw new Error('rows[1] is not fee_full');
  }
  row.applicationFee = paise;
}

/** The candidate `c32-sample` of a configuration whose row `fee_full` has another fee. */
export function sampleWithFee(fee: Record<string, unknown>, id = 'c32-sample'): JsonObject {
  return {
    id,
    values: sample32(),
    expected: { overall: 'eligible', ageResult: 'meets', bandId: 'g_mf', fee },
  };
}

/**
 * The corrigendum `v2` of TC-R1-10-21: `closesAt` 2024-03-31T23:59:59+05:30 and the application
 * fee 16000 of `fee_full`, with a candidate that matches it.
 */
export function corrigendum(version = 2, code = CODE): TreeDrive {
  return {
    code,
    version,
    edit: (config) => {
      config.closesAt = '2024-03-31T23:59:59+05:30';
      setFullFee(config, 16000);
    },
    candidates: [sampleWithFee(FULL_FEE_16000)],
  };
}

/** A version 3 of exam 32: the corrigendum and another advertisement number. */
export function thirdVersion(): TreeDrive {
  return {
    version: 3,
    edit: (config) => {
      config.closesAt = '2024-03-31T23:59:59+05:30';
      config.advertisementNo = 'KPCONSLADYCONS24/C2';
      setFullFee(config, 16000);
    },
    candidates: [sampleWithFee(FULL_FEE_16000)],
  };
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
