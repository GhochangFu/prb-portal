// `drive-config check` as a process (the built dist/cli.js): the report text does not depend on
// the time zone of the process.
import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { reportText, runDrive } from '@prb/drives';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLI_JS, runProcess } from './support/cli.js';
import { CODE, configPath, makeTree, passingThree } from './support/trees.js';

let root: string | undefined;

beforeAll(async () => {
  if (!existsSync(CLI_JS)) {
    throw new Error(
      'Build first: pnpm --filter @prb/drive-config build (pnpm --filter @prb/drive-config test does it)',
    );
  }
  // The committed exam 32 configuration with a candidate file of the test. (The committed
  // candidate file and report of exam 32 come with Tasks 6 and 7.)
  root = await makeTree([{ candidates: passingThree() }]);
});

afterAll(async () => {
  if (root !== undefined) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('drive-config check as a process', () => {
  function treeRoot(): string {
    if (root === undefined) {
      throw new Error('no tree');
    }
    return root;
  }

  it('TC-R1-10-35 the report text is the same in 2 time zones', async () => {
    const root = treeRoot();
    const args = ['check', configPath(root), '--root', root];
    const runs = [
      await runProcess(args, { TZ: 'UTC' }),
      await runProcess(args, { TZ: 'UTC' }),
      await runProcess(args, { TZ: 'Asia/Kolkata' }),
    ];
    const expected = reportText(
      runDrive({
        configPath: configPath(root),
        config: new Uint8Array(readFileSync(configPath(root))),
        candidates: new Uint8Array(readFileSync(join(root, CODE, 'v1.candidates.json'))),
        openPoints: null,
      }),
    );
    for (const run of runs) {
      expect(run.code).toBe(0);
      expect(run.stderr).toBe('');
      expect(run.stdout).toBe(expected);
    }
    const report = JSON.parse(expected) as Record<string, unknown>;
    expect(report.status).toBe('passed');
    expect(Object.keys(report).filter((key) => /time|date|At$/i.test(key))).toEqual([]);
  });

  it('TC-R1-10-35 the process prints the fixed lines and no stack', async () => {
    const root = treeRoot();
    const missing = await runProcess(['check', configPath(root, CODE, 7), '--root', root]);
    expect(missing).toEqual({ code: 2, stdout: '', stderr: 'file not found\n' });
    const unknown = await runProcess(['check', configPath(root), '--force']);
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toMatch(/^unknown option/);
    const usage = await runProcess(['check']);
    expect(usage.code).toBe(2);
    expect(usage.stderr).toMatch(/^usage: /m);
    for (const run of [missing, unknown, usage]) {
      expect(run.stderr).not.toMatch(/\bat \S*[/\\]/);
      expect(run.stderr).not.toContain('Error:');
    }
  });
});
