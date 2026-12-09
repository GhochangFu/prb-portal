// `drive-config check` as a process (the built dist/cli.js): the report text does not depend on
// the time zone of the process.
import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLI_JS, runProcess } from './support/cli.js';
import { CODE, REPO_DRIVES_ROOT, configPath, makeTree, passingThree } from './support/trees.js';

let root: string | undefined;

beforeAll(async () => {
  if (!existsSync(CLI_JS)) {
    throw new Error(
      'Build first: pnpm --filter @prb/drive-config build (pnpm --filter @prb/drive-config test does it)',
    );
  }
  // A tree of the test for the error lines (a path that does not exist in it).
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

  it('TC-R1-10-35 the report text is the same in 2 time zones and equals the committed report', async () => {
    // The committed exam 32 files, with the default drives root of the command.
    const args = ['check', join(REPO_DRIVES_ROOT, CODE, 'v1.json')];
    const runs = [
      await runProcess(args, { TZ: 'UTC' }),
      await runProcess(args, { TZ: 'UTC' }),
      await runProcess(args, { TZ: 'Asia/Kolkata' }),
    ];
    const expected = readFileSync(join(REPO_DRIVES_ROOT, CODE, 'v1.report.json'), 'utf8');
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
