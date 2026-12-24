// The parts of the tests in CI (R1-123): each package and each test file runs in exactly 1 part, and
// the job `test-merge` checks what a part alone cannot check.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  packages,
  packagesOfParts,
  readWorkflow,
  testCiPackages,
  type Group,
  type Step,
} from './ci-parts.js';
import { listTestFiles } from './merge-parts.js';
import { repoRoot } from './paths.js';

const wf = readWorkflow();
const testJob = wf.jobs.test;
const mergeJob = wf.jobs['test-merge'];
const groups = testJob?.strategy?.matrix?.include ?? [];
const steps = testJob?.steps ?? [];
const all = testCiPackages();
const apiGroups = groups.filter((g) => g.api !== undefined);

const runOf = (step: Step | undefined): string => step?.run ?? '';
const apiStep = steps.findIndex((step) => runOf(step).includes('test:ci:part'));

// The parts that run a package.
function partsWith(name: string, names: readonly string[]): string[] {
  return Object.entries(packagesOfParts(groups, names))
    .filter(([, taken]) => taken.includes(name))
    .map(([part]) => part);
}

// True when the parts are 1/n to n/n, each 1 time.
function complete(list: readonly Pick<Group, 'api'>[]): boolean {
  const wanted = list.map((_, i) => `${String(i + 1)}/${String(list.length)}`);
  return list.length > 0 && JSON.stringify(list.map((g) => g.api)) === JSON.stringify(wanted);
}

describe('the packages of the parts', () => {
  it('TC-R1-123-01 each package runs in exactly 1 part, and the API suite in all of its own parts', () => {
    for (const name of all.filter((n) => n !== 'api')) {
      expect(partsWith(name, all), name).toHaveLength(1);
    }
    expect(partsWith('api', all)).toEqual(apiGroups.map((g) => g.group));
    // No part names a package that does not exist, also not with `!`.
    for (const g of groups) {
      for (const word of (g.filter ?? '').split(/\s+/).filter((text) => text !== '')) {
        expect(all).toContain(word.replace(/^--filter=!?/, ''));
      }
    }
  });

  it('TC-R1-123-02 a new package runs in exactly 1 part, with no change of ci.yml', () => {
    expect(partsWith('@prb/new-sample', [...all, '@prb/new-sample'])).toEqual(['apps']);
  });

  it('TC-R1-123-03 the parts of the API suite are complete, each 1 time', () => {
    expect(complete(apiGroups)).toBe(true);
    expect(apiGroups.length).toBeGreaterThanOrEqual(2);
    expect(complete([{ api: '1/3' }, { api: '2/3' }])).toBe(false);
    expect(complete([{ api: '1/2' }, { api: '1/2' }])).toBe(false);
    expect(complete([{ api: '1/2' }, { api: '2/3' }])).toBe(false);
    expect(steps[apiStep]?.if).toBe('matrix.api');
    expect(steps[apiStep]?.env).toEqual({ SHARD: '${{ matrix.api }}' });
    // The API is built first: some tests need the built packages. The name of the blob report has
    // the number of the part (merge-parts.ts).
    expect(runOf(steps[apiStep]).trim().split('\n')).toEqual([
      'pnpm turbo run build --filter=api...',
      'pnpm --filter api test:ci:part --shard="$SHARD" --outputFile.blob="reports/blob-${SHARD/\\//-}.json"',
    ]);
  });
});

// Each vitest run of the CI: the package and the script. A step for more than 1 matrix entry counts
// 1 time: the parts of the API suite are 1 run (TC-R1-123-04 in merge-parts.test.ts), and the image
// tests run for 1 image in each entry.
function ciRuns(): [string, string][] {
  const runs: [string, string][] = Object.entries(packagesOfParts(groups, all))
    .filter(([part]) => !apiGroups.some((g) => g.group === part))
    .flatMap(([, names]) => names.map((name): [string, string] => [name, 'test:ci']));
  const lines = Object.values(wf.jobs)
    .flatMap((job) => job.steps ?? [])
    .flatMap((step) => runOf(step).split('\n'));
  for (const line of lines) {
    const match = /pnpm --filter (\S+) (test:\S+)/.exec(line);
    if (match) runs.push([match[1] ?? '', match[2] ?? '']);
  }
  return runs;
}

function filesBelow(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (!entry.isDirectory()) return pattern.test(entry.name) ? [path] : [];
    return ['node_modules', 'dist', '.next', '.turbo', 'reports', 'coverage'].includes(entry.name)
      ? []
      : filesBelow(path, pattern);
  });
}

describe('the test files of the parts', () => {
  it('TC-R1-123-04 each test file of each package is in exactly 1 run of the CI', async () => {
    const byName = new Map(packages().map((pkg) => [pkg.name, pkg]));
    const vitestRuns = ciRuns().flatMap(([name, script]) => {
      const pkg = byName.get(name);
      const command = pkg?.scripts[script] ?? '';
      if (pkg === undefined || !command.includes('vitest run')) return [];
      const config = /--config (\S+)/.exec(command)?.[1];
      return [{ dir: pkg.dir, options: config === undefined ? [] : ['--config', config] }];
    });
    expect(vitestRuns.length).toBeGreaterThan(all.length);
    // 4 lists at the same time, as the packages of a group.
    const listed: string[] = [];
    const queue = [...vitestRuns];
    const worker = async (): Promise<void> => {
      for (let run = queue.shift(); run !== undefined; run = queue.shift()) {
        const { dir, options } = run;
        const files = await listTestFiles(dir, options);
        listed.push(...files.map((file) => relative(repoRoot, join(dir, file))));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const onDisk = ['apps', 'packages']
      .flatMap((dir) => filesBelow(join(repoRoot, dir), /\.test\.[cm]?[jt]sx?$/))
      .map((file) => relative(repoRoot, file));
    expect(onDisk.length).toBeGreaterThan(1000);
    // A file that no run takes, or that 2 runs take, makes a difference of the 2 lists.
    expect(listed.sort()).toEqual(onDisk.sort());
    // The browser tests of the apps: TC-R1-98-03 proves the parts of their Playwright projects.
    const specs = filesBelow(join(repoRoot, 'apps'), /\.spec\.[cm]?[jt]sx?$/);
    for (const file of specs) {
      expect(relative(repoRoot, file)).toMatch(/^apps\/(portal|console|ui-gallery)\/e2e\//);
    }
    expect(filesBelow(join(repoRoot, 'packages'), /\.spec\.[cm]?[jt]sx?$/)).toEqual([]);
  }, 120_000);
});

describe('the coverage limits in CI', () => {
  it('TC-R1-123-08 the limits of each package are checked exactly 1 time', () => {
    for (const { name, dir, scripts } of packages()) {
      if (!all.includes(name)) continue;
      const config = readFileSync(`${dir}/vitest.config.ts`, 'utf8');
      expect(config, name).toMatch(/thresholds:\s*\{[\s\S]*?\blines:\s*\d+/);
      // The run on a computer and the run of the whole suite check the limits.
      for (const script of ['test', 'test:ci']) {
        const first = scripts[script]?.split('&&').find((part) => part.includes('vitest run'));
        expect(first, `${name} ${script}`).toContain('--coverage');
        expect(first, `${name} ${script}`).not.toContain('--config');
      }
      // Only the API suite has a run with no limits, and the merge checks them.
      expect(scripts['test:ci:part'] !== undefined, name).toBe(name === 'api');
    }
    const merges = (mergeJob?.steps ?? []).filter((step) => runOf(step).includes('merge-parts.ts'));
    expect(merges.map((step) => step.run)).toEqual([
      'node packages/repo-tests/src/merge-parts.ts apps/api parts',
    ]);
  });
});

describe('the timing tests of the parts', () => {
  it('TC-R1-123-10 each timing run is a step of its own, after the run of its part', () => {
    const parallel = steps.findIndex((step) => runOf(step).trim() === 'pnpm test:ci $FILTER');
    for (const { name, scripts } of packages()) {
      const timing = steps.filter(
        (step) => runOf(step).trim() === `pnpm --filter ${name} test:timing:ci`,
      );
      expect(timing, name).toHaveLength(scripts['test:timing:ci'] === undefined ? 0 : 1);
      if (timing[0] === undefined) continue;
      const part = /^matrix\.group == '([a-z0-9-]+)'$/.exec(timing[0].if ?? '')?.[1] ?? '';
      expect(partsWith(name, all), name).toContain(part);
      expect(steps.indexOf(timing[0])).toBeGreaterThan(name === 'api' ? apiStep : parallel);
    }
  });
});

describe('a failed or stopped part', () => {
  it('TC-R1-123-11 a part that fails or stops makes a red check, not only a skipped check', () => {
    expect(testJob?.strategy?.['fail-fast']).toBe(false);
    const text = readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8');
    expect(text).not.toContain('continue-on-error');
    expect(text).not.toMatch(/\|\|\s*(true|:|exit 0)/);
    // The merge job runs also after a failed part. Its last step then fails.
    expect(mergeJob?.needs).toBe('test');
    expect(mergeJob?.if).toBe('${{ !cancelled() }}');
    const last = mergeJob?.steps?.at(-1);
    expect(last?.if).toBe('always()');
    expect(last?.env).toEqual({ RESULT: '${{ needs.test.result }}' });
    expect(last?.run).toBe('test "$RESULT" = success');
  });

  it('TC-R1-123-12 the time limit is not higher, and no part writes over the report of another', () => {
    expect(testJob?.['timeout-minutes']).toBeLessThanOrEqual(60);
    expect(new Set(groups.map((g) => g.group)).size).toBe(groups.length);
    const uploads = [testJob, mergeJob].map(
      (job) =>
        job?.steps?.find((step) => step.uses?.startsWith('actions/upload-artifact@'))?.with?.name,
    );
    expect(uploads).toEqual(['test-reports-${{ matrix.group }}', 'test-reports-merge']);
    const download = mergeJob?.steps?.find((step) =>
      step.uses?.startsWith('actions/download-artifact@'),
    );
    expect(download?.with).toEqual({ pattern: 'test-reports-api-*', path: 'parts' });
    for (const g of groups) {
      expect(g.group.startsWith('api-'), g.group).toBe(g.api !== undefined);
    }
    // No retry, no run without tests, no `only`: in no script and in no vitest configuration.
    for (const { name, dir, scripts } of packages()) {
      const configs = readdirSync(dir).filter((file) => /^vitest\..*config\.ts$/.test(file));
      for (const file of configs) {
        expect(readFileSync(join(dir, file), 'utf8'), `${name} ${file}`).not.toMatch(
          /\b(retry|passWithNoTests|allowOnly|bail)\b/,
        );
      }
      for (const [script, command] of Object.entries(scripts)) {
        expect(command, `${name} ${script}`).not.toMatch(
          /--(retry|passWithNoTests|allowOnly|bail|exclude)/,
        );
      }
    }
  });
});

describe('the checks in the README', () => {
  it('TC-R1-123-13 the README names the merge check, and no check that does not exist', () => {
    const readme = readFileSync(`${repoRoot}README.md`, 'utf8');
    expect(readme).toContain('`test-merge`');
    // 1 check for each job, or for each entry of its matrix.
    const checks = Object.values(wf.jobs).map(({ strategy }) => {
      const matrix = strategy?.matrix;
      return matrix === undefined ? 1 : (matrix.include ?? matrix.app ?? []).length;
    });
    const total = checks.reduce((sum, count) => sum + count, 0);
    expect(readme).toContain(`A pull request has ${String(total)} checks`);
    expect(readme).toContain(
      `the ${String(groups.length)} \`test\` jobs, \`test-merge\`, the ${String(wf.jobs.build?.strategy?.matrix?.app?.length)} \`build\` jobs`,
    );
    const named = [...readme.matchAll(/`test \(([^)]+)\)`/g)].map((match) => match[1]);
    expect([...new Set(named)].sort()).toEqual(groups.map((g) => g.group).sort());
  });
});
