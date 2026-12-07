import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

interface Step {
  uses?: string;
  run?: string;
  if?: string;
}
interface Job {
  permissions?: Record<string, string>;
  services?: Record<string, { image: string }>;
  strategy?: { matrix?: { app?: string[] } };
  steps?: Step[];
}
interface Workflow {
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

describe('.github/workflows/ci.yml', () => {
  it('TC-R1-01-40 has all gate jobs, pinned actions and least permissions', () => {
    const text = readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8');
    const wf = parse(text) as Workflow;
    expect(Object.keys(wf.jobs)).toEqual(
      expect.arrayContaining([
        'format',
        'secret-scan',
        'sast',
        'lint',
        'typecheck',
        'test',
        'dependency-scan',
        'build',
      ]),
    );
    const uses = Object.values(wf.jobs).flatMap((j) => (j.steps ?? []).map((s) => s.uses));
    for (const u of uses.filter((x): x is string => x !== undefined)) {
      expect(u).toMatch(/@[0-9a-f]{40}$/);
    }
    expect(wf.permissions).toEqual({ contents: 'read' });
    for (const [name, job] of Object.entries(wf.jobs)) {
      if (name === 'build') expect(job.permissions?.packages).toBe('write');
      else expect(job.permissions?.packages).toBeUndefined();
    }
    // Images are pushed only on a push to main, by a step with that condition.
    const pushSteps = (wf.jobs.build?.steps ?? []).filter((st) => st.run?.includes('docker push'));
    expect(pushSteps.length).toBeGreaterThan(0);
    for (const st of pushSteps) {
      expect(st.if).toContain("github.event_name == 'push'");
      expect(st.if).toContain('refs/heads/main');
    }
    const services = Object.values(wf.jobs.test?.services ?? {}).map((s) => s.image.split('@')[0]);
    expect(services).toEqual(expect.arrayContaining(['postgres:16-alpine', 'redis:7-alpine']));
  });

  it('TC-R1-05-78 the build job makes the otp image, and the dev-stack job builds otp', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    expect(wf.jobs.build?.strategy?.matrix?.app).toEqual([
      'api',
      'otp',
      'worker',
      'portal',
      'console',
    ]);
    const runs = (wf.jobs['dev-stack']?.steps ?? []).map((step) => step.run ?? '');
    const build = runs.find((run) => run.includes('turbo run build')) ?? '';
    expect(build.split(' ')).toEqual(
      expect.arrayContaining(['--filter=api...', '--filter=otp...']),
    );
    expect(runs).toContain('pnpm --filter @prb/repo-tests test:dev-stack');
  });
});

describe('the timing tests in CI', () => {
  it('TC-R1-05-55 (CI) the timing tests of apps/otp run alone, after all other tests', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const runs = (wf.jobs.test?.steps ?? []).map((st) => st.run ?? '');
    const all = runs.findIndex((run) => run.trim() === 'pnpm test:ci');
    const timing = runs.findIndex((run) => run.trim() === 'pnpm --filter otp test:timing:ci');
    expect(all).toBeGreaterThanOrEqual(0);
    expect(timing).toBeGreaterThan(all);
    // The parallel run of all packages must not hold the timing run: other tests load the runner.
    const otp = JSON.parse(readFileSync(`${repoRoot}apps/otp/package.json`, 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(otp.scripts['test:ci']).not.toContain('vitest.timing.config.ts');
    expect(otp.scripts['test:timing:ci']).toContain('vitest.timing.config.ts');
    expect(otp.scripts['test:timing:ci']).toContain('reports/junit-timing.xml');
  });

  it('TC-R1-42-70 (CI) the tests of main.js of the API and the worker run alone, after all other tests', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const runs = (wf.jobs.test?.steps ?? []).map((st) => (st.run ?? '').trim());
    const all = runs.indexOf('pnpm test:ci');
    expect(all).toBeGreaterThanOrEqual(0);
    for (const app of ['api', 'worker']) {
      expect(runs.indexOf(`pnpm --filter ${app} test:timing:ci`), app).toBeGreaterThan(all);
      const pkg = JSON.parse(readFileSync(`${repoRoot}apps/${app}/package.json`, 'utf8')) as {
        scripts: Record<string, string>;
      };
      expect(pkg.scripts['test:ci'], app).not.toContain('vitest.timing.config.ts');
      expect(pkg.scripts['test:timing:ci'], app).toContain('vitest.timing.config.ts');
      expect(pkg.scripts['test:timing:ci'], app).toContain('reports/junit-timing.xml');
    }
  });
});
