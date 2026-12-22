import { readFileSync } from 'node:fs';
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
}

const BROWSER_LINE = 'pnpm --filter @prb/drives test:browser';

describe('the browser run of @prb/drives', () => {
  it('TC-R1-10-37 (CI) the browser run of @prb/drives is in the CI e2e step', () => {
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
    // No other step of the workflow runs the browser tests of the drives.
    const others = Object.values(wf.jobs)
      .flatMap((job) => job.steps ?? [])
      .filter((step) => step !== steps[e2e])
      .filter((step) => (step.run ?? '').includes(BROWSER_LINE));
    expect(others).toEqual([]);
  });

  it('TC-R1-10-37 (CI) the Node tests of @prb/drives need no browser', () => {
    const pkg = JSON.parse(
      readFileSync(`${repoRoot}packages/drives/package.json`, 'utf8'),
    ) as PackageJson;
    expect(pkg.scripts.test).not.toContain('browser');
    expect(pkg.scripts['test:ci']).not.toContain('browser');
    expect(pkg.scripts['test:browser']).toContain('vitest.browser.config.ts');
    expect(pkg.scripts['test:browser']).toContain('reports/e2e-junit.xml');
    const config = readFileSync(`${repoRoot}packages/drives/vitest.config.ts`, 'utf8');
    expect(config).toContain("'test/**/*.test.ts'");
    expect(config).not.toContain('browser/');
  });
});
