import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

interface Step {
  name?: string;
  if?: string;
  run?: string;
}
interface Workflow {
  jobs: Record<string, { steps?: Step[] }>;
}
interface PackageJson {
  scripts: Record<string, string>;
  dependencies?: Record<string, string>;
}

const BROWSER_LINE = 'pnpm --filter @prb/rules test:browser';
const TIMING_LINE = 'pnpm --filter @prb/rules test:timing:ci';

describe('the browser run of @prb/rules', () => {
  it('TC-R1-09-71 the browser run of the rule engine is in the CI e2e step', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const steps = wf.jobs.test?.steps ?? [];
    const e2e = steps.findIndex((step) => step.name === 'e2e pages (Playwright)');
    // 1 part of the matrix runs this step (TC-R1-98-01), so the tests run exactly once.
    expect(steps[e2e]?.if).toBe("matrix.e2e == 'pages'");
    const lines = (steps[e2e]?.run ?? '').split('\n').map((line) => line.trim());
    const install = steps.findIndex((step) =>
      step.run?.includes('playwright install --with-deps chromium'),
    );
    expect(steps[install]?.if).toBe('matrix.e2e');
    expect(e2e).toBeGreaterThan(install);
    expect(lines.filter((line) => line === BROWSER_LINE)).toHaveLength(1);
    // No other step of the workflow has a command of the rule engine, except the timing run.
    const others = Object.values(wf.jobs)
      .flatMap((job) => job.steps ?? [])
      .filter((step) => step !== steps[e2e] && step.run?.trim() !== TIMING_LINE)
      .filter((step) => JSON.stringify(step).includes('@prb/rules'));
    expect(others).toEqual([]);
  });

  it('TC-R1-09-72 the Node tests of the rule engine need no browser', () => {
    const pkg = JSON.parse(
      readFileSync(`${repoRoot}packages/rules/package.json`, 'utf8'),
    ) as PackageJson;
    expect(pkg.scripts.test).not.toContain('browser');
    expect(pkg.scripts['test:ci']).not.toContain('browser');
    expect(pkg.scripts['test:browser']).toContain('vitest.browser.config.ts');
    expect(pkg.scripts['test:browser']).toContain('reports/e2e-junit.xml');
    const config = readFileSync(`${repoRoot}packages/rules/vitest.config.ts`, 'utf8');
    expect(config).toContain("'test/**/*.test.ts'");
    expect(config).not.toContain('browser/');
    expect(pkg.dependencies).toEqual({ zod: '^4.6.7' });
  });
});

describe('the timing run of @prb/rules', () => {
  it('TC-R1-09-17 (CI) the wall-clock tests of the rule engine run alone, after all other tests', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const runs = (wf.jobs.test?.steps ?? []).map((step) => step.run?.trim() ?? '');
    // The parallel run of the packages of a group of the test job (ci-workflow.test.ts).
    const all = runs.indexOf('pnpm test:ci $FILTER');
    expect(all).toBeGreaterThanOrEqual(0);
    // The parallel run of all packages loads the runner: a time limit can then fail.
    expect(runs.indexOf(TIMING_LINE)).toBeGreaterThan(all);
    const pkg = JSON.parse(
      readFileSync(`${repoRoot}packages/rules/package.json`, 'utf8'),
    ) as PackageJson;
    expect(pkg.scripts['test:ci']).not.toContain('vitest.timing.config.ts');
    expect(pkg.scripts['test:timing:ci']).toContain('vitest.timing.config.ts');
    expect(pkg.scripts['test:timing:ci']).toContain('reports/junit-timing.xml');
    expect(pkg.scripts.test).toContain('vitest.timing.config.ts');
    const config = readFileSync(`${repoRoot}packages/rules/vitest.config.ts`, 'utf8');
    expect(config).toContain("'test/timing/**'");
    expect(existsSync(`${repoRoot}packages/rules/vitest.timing.config.ts`)).toBe(true);
    expect(existsSync(`${repoRoot}packages/rules/test/timing/schema.timing.test.ts`)).toBe(true);
  });
});
