import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
}
// 1 entry of the matrix of the test job: a group of packages (`filter`), or a part of the browser
// tests (`e2e`, and `shard` for the portal).
interface Group {
  group: string;
  filter?: string;
  e2e?: string;
  shard?: string;
}
interface Job {
  name?: string;
  permissions?: Record<string, string>;
  services?: Record<string, { image: string }>;
  env?: Record<string, string>;
  strategy?: {
    'fail-fast'?: boolean;
    matrix?: { app?: string[]; include?: Group[] };
  };
  steps?: Step[];
}
interface Workflow {
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

// The parallel run of the packages of 1 group of the test job: the root script test:ci with the
// filter of the group.
const PARALLEL_RUN = 'pnpm test:ci $FILTER';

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
    const all = runs.findIndex((run) => run.trim() === PARALLEL_RUN);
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
});

describe('the parallel test run in CI', () => {
  it('TC-R1-06-126 the root test:ci script runs at most 4 package tasks at the same time', () => {
    const root = JSON.parse(readFileSync(`${repoRoot}package.json`, 'utf8')) as {
      scripts: Record<string, string>;
    };
    // All packages share 1 PostgreSQL and 1 Redis in the CI test job: more parallel tasks make the
    // database tests slow (owner decision of 2026-12-08).
    expect(root.scripts['test:ci']).toBe('turbo run test:ci --concurrency=4');
    // Each group of the test job runs the root script for its packages (TC-R1-05-55, TC-R1-01-51).
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const runs = (wf.jobs.test?.steps ?? []).map((st) => st.run?.trim() ?? '');
    expect(runs).toContain(PARALLEL_RUN);
  });
});

describe('the entry file tests in CI', () => {
  it('TC-R1-01-51 the entry file tests of api, worker and otp run alone, after all other tests', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const runs = (wf.jobs.test?.steps ?? []).map((st) => st.run?.trim() ?? '');
    const all = runs.indexOf(PARALLEL_RUN);
    expect(all).toBeGreaterThanOrEqual(0);
    const entryTests: Record<string, string> = {
      api: 'test/timing/main.test.ts',
      worker: 'test/timing/main.test.ts',
      otp: 'test/timing/main.test.ts',
    };
    for (const [app, file] of Object.entries(entryTests)) {
      // The parallel run loads the runner: the start of a process can then take more than 10 s.
      expect(runs.indexOf(`pnpm --filter ${app} test:timing:ci`)).toBeGreaterThan(all);
      const pkg = JSON.parse(readFileSync(`${repoRoot}apps/${app}/package.json`, 'utf8')) as {
        scripts: Record<string, string>;
      };
      expect(pkg.scripts['test:ci']).not.toContain('vitest.timing.config.ts');
      expect(pkg.scripts['test:timing:ci']).toContain('vitest.timing.config.ts');
      expect(pkg.scripts['test:timing:ci']).toContain('reports/junit-timing.xml');
      expect(pkg.scripts.test).toContain('vitest.timing.config.ts');
      const config = readFileSync(`${repoRoot}apps/${app}/vitest.config.ts`, 'utf8');
      expect(config).toContain("'test/timing/**'");
      expect(existsSync(`${repoRoot}apps/${app}/${file}`)).toBe(true);
      expect(existsSync(`${repoRoot}apps/${app}/test/main.test.ts`)).toBe(false);
    }
  });
});

// Each test file of packages/* and apps/*, with no node_modules, dist or .next.
function testFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.next', '.turbo'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...testFiles(path));
    else if (entry.name.endsWith('.test.ts')) out.push(path);
  }
  return out;
}

// A call that starts a process with the argument 'lint', for example
// execFileSync('pnpm', ['--filter', 'x', 'lint']).
const LINT_RUN =
  /\b(execFileSync|execSync|spawnSync|spawn|execFile|exec)\s*\([^;]*?['"`]lint['"`]/s;

describe('the lint run in CI', () => {
  it('TC-R1-01-52 (patterns) the pattern finds a lint run in a test', () => {
    expect("execFileSync('pnpm', ['--filter', '@prb/summary', 'lint'], {})").toMatch(LINT_RUN);
    expect('spawnSync("pnpm", ["lint"])').toMatch(LINT_RUN);
    expect("execFileSync('git', ['ls-files'])").not.toMatch(LINT_RUN);
    expect("execFileSync('docker', ['run']); const name = 'lint';").not.toMatch(LINT_RUN);
  });

  it('TC-R1-01-52 no test file runs lint; the lint job runs it for each package', () => {
    // A lint run in a test takes minutes in the parallel run and can pass the time limit of the
    // test (TC-R1-04-70 on main 5dd42db: spawnSync pnpm ETIMEDOUT after 180 s).
    const files = [...testFiles(`${repoRoot}packages`), ...testFiles(`${repoRoot}apps`)];
    expect(files.length).toBeGreaterThan(50);
    const running = files
      // This file holds the samples of the pattern test above.
      .filter((file) => !file.endsWith(join('repo-tests', 'src', 'ci-workflow.test.ts')))
      .filter((file) => LINT_RUN.test(readFileSync(file, 'utf8')))
      .map((file) => relative(repoRoot, file));
    expect(running).toEqual([]);

    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const lintRuns = (wf.jobs.lint?.steps ?? []).map((st) => st.run?.trim() ?? '');
    expect(lintRuns).toContain('pnpm lint');
    const root = JSON.parse(readFileSync(`${repoRoot}package.json`, 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(root.scripts.lint).toBe('turbo run lint');
    const summary = JSON.parse(
      readFileSync(`${repoRoot}packages/summary/package.json`, 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(summary.scripts.lint).toBe('eslint .');
  });
});

// The name of each package of apps/* and packages/* that has a test:ci script.
function testCiPackages(): string[] {
  const names: string[] = [];
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(`${repoRoot}${group}`, { withFileTypes: true })) {
      const file = `${repoRoot}${group}/${entry.name}/package.json`;
      if (!entry.isDirectory() || !existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
        name: string;
        scripts?: Record<string, string>;
      };
      if (pkg.scripts?.['test:ci'] !== undefined) names.push(pkg.name);
    }
  }
  return names.sort();
}

// The packages that a filter of turbo selects. Only `--filter=<name>` (these packages) or only
// `--filter=!<name>` (all packages except these) are allowed: no paths, globs or `...`.
function selected(filter: string, all: readonly string[]): string[] {
  const words = filter.split(/\s+/).filter((word) => word !== '');
  for (const word of words) expect(word).toMatch(/^--filter=!?(@prb\/)?[a-z][a-z0-9-]*$/);
  const names = words.map((word) => word.slice('--filter='.length));
  const out = names.filter((name) => name.startsWith('!'));
  if (out.length === 0) return [...names].sort();
  expect(out).toHaveLength(names.length);
  return all.filter((name) => !out.includes(`!${name}`));
}

describe('the parallel test jobs in CI', () => {
  it('TC-R1-01-53 the test job runs in parallel groups that take their packages by name', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const job = wf.jobs.test;
    // Each group is its own job with its own PostgreSQL, Redis and the same environment.
    expect(job?.name).toBe('test (${{ matrix.group }})');
    expect(job?.strategy?.['fail-fast']).toBe(false);
    expect(Object.keys(job?.services ?? {}).sort()).toEqual(['postgres', 'redis']);
    expect(Object.keys(job?.env ?? {}).sort()).toEqual(['TEST_POSTGRES_URL', 'TEST_REDIS_URL']);
    const groups = job?.strategy?.matrix?.include ?? [];
    expect(groups.map((g) => g.group)).toEqual([
      'audit',
      'db',
      'apps',
      'e2e-pages',
      'e2e-portal-1',
      'e2e-portal-2',
      'e2e-console',
    ]);

    // Each package with a test:ci script runs in exactly 1 group. The group `apps` takes each
    // package that no other group names, so a new package needs no change of the workflow.
    const all = testCiPackages();
    expect(all.length).toBeGreaterThan(15);
    const byGroup = Object.fromEntries(
      groups
        .filter((g) => g.e2e === undefined)
        .map((g) => [g.group, selected(g.filter ?? '', all)]),
    );
    for (const names of Object.values(byGroup)) {
      for (const name of names) expect(all).toContain(name);
    }
    expect(Object.values(byGroup).flat().sort()).toEqual(all);
    expect(byGroup.audit).toEqual(['@prb/audit']);
    expect(groups.find((g) => g.group === 'apps')?.filter).not.toMatch(/--filter=[^!]/);
    // An entry is a group of packages or a part of the browser tests, not both and not nothing.
    for (const g of groups) expect(g.filter === undefined, g.group).toBe(g.e2e !== undefined);

    // The parallel run takes the filter of its group; the e2e parts have no parallel run.
    const steps = job?.steps ?? [];
    const parallel = steps.find((st) => st.run?.trim() === PARALLEL_RUN);
    expect(parallel?.if).toBe('!matrix.e2e');
    expect(parallel?.env).toEqual({ FILTER: '${{ matrix.filter }}' });

    // The timing runs are in the group of their packages, after its parallel run (TC-R1-01-51).
    const timing = steps.filter((st) => st.run?.includes('test:timing:ci'));
    expect(timing.map((st) => st.run?.trim())).toEqual([
      'pnpm --filter otp test:timing:ci',
      'pnpm --filter api test:timing:ci',
      'pnpm --filter worker test:timing:ci',
      'pnpm --filter @prb/rules test:timing:ci',
    ]);
    for (const st of timing) expect(st.if).toBe("matrix.group == 'apps'");
    expect(byGroup.apps).toEqual(expect.arrayContaining(['otp', 'api', 'worker', '@prb/rules']));
    for (const kind of ['pages', 'portal', 'console']) {
      const e2e = steps.find((st) => st.name === `e2e ${kind} (Playwright)`);
      expect(e2e?.if).toBe(`matrix.e2e == '${kind}'`);
    }

    // Each group keeps its reports under its own artifact name.
    const upload = steps.find((st) => st.uses?.startsWith('actions/upload-artifact@'));
    expect(upload?.if).toBe('always()');
    expect(JSON.stringify(upload)).toContain('test-reports-${{ matrix.group }}');
  });
});

// The apps with browser tests, and the Playwright projects of each. The chromium projects need no
// Docker; the other projects start containers (a setup project) and remove them (a teardown).
const E2E_PROJECTS: Record<string, string[]> = {
  portal: ['chromium', 'profile-setup', 'profile-teardown', 'profile', 'account'],
  console: ['chromium', 'admin-setup', 'admin-teardown', 'admin'],
  'ui-gallery': ['chromium'],
};

function linesOf(step: Step): string[] {
  return (step.run ?? '').split('\n').map((line) => line.trim());
}

describe('the order of the browser tests in CI', () => {
  it('TC-R1-01-97 no browser test runs while the tests of another app start or remove containers', () => {
    // A container that starts or stops changes the network of the runner. Chromium then stops its
    // open requests (net::ERR_NETWORK_CHANGED): a page loses a script or a font. So each part has
    // its own runner, and a part has 1 run of Playwright tests: the tests that need no Docker, or
    // the tests of 1 app that start containers.
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const runs = (wf.jobs.test?.steps ?? [])
      .filter((step) => step.run?.includes('test:e2e'))
      .map((step) => [step.if, linesOf(step).filter((line) => line.includes('test:e2e'))]);
    expect(runs).toEqual([
      [
        "matrix.e2e == 'pages'",
        ['pnpm --filter portal --filter console --filter ui-gallery test:e2e --project=chromium'],
      ],
      [
        "matrix.e2e == 'portal'",
        [
          'E2E_JUNIT=reports/e2e-services-junit.xml pnpm --filter portal test:e2e --project=profile --project=account --shard="$SHARD" --output=test-results/services',
        ],
      ],
      [
        "matrix.e2e == 'console'",
        [
          'E2E_JUNIT=reports/e2e-services-junit.xml pnpm --filter console test:e2e --project=admin --output=test-results/services',
        ],
      ],
    ]);
  });

  it('TC-R1-01-97 the runs take each Playwright project, and each run keeps its own report', () => {
    for (const [app, projects] of Object.entries(E2E_PROJECTS)) {
      const config = readFileSync(`${repoRoot}apps/${app}/playwright.config.ts`, 'utf8');
      const names = [...config.matchAll(/^\s+name: '([a-z-]+)',$/gm)].map((match) => match[1]);
      // A new project needs a place in the runs of the test above.
      expect(names, app).toEqual(projects);
      if (projects.length > 1) {
        expect(config, app).toContain("process.env.E2E_JUNIT ?? 'reports/e2e-junit.xml'");
      }
    }
  });

  it('TC-R1-01-100 a failed browser test keeps its page snapshot and its events, and no other file', () => {
    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const upload = (wf.jobs.test?.steps ?? []).find((step) =>
      step.uses?.startsWith('actions/upload-artifact@'),
    );
    const paths = (upload?.with?.path ?? '').split('\n').map((line) => line.trim());
    expect(upload?.if).toBe('always()');
    // The tests also write files with candidate values (a PDF) to test-results: name each file.
    expect(paths.filter((path) => path.includes('test-results'))).toEqual([
      'apps/*/test-results/**/error-context.md',
      'apps/*/test-results/**/page-events.txt',
    ]);
  });
});

describe('the parallel parts of the browser tests in CI', () => {
  const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
  const groups = wf.jobs.test?.strategy?.matrix?.include ?? [];
  const parts = groups.filter((g) => g.e2e !== undefined);
  const steps = wf.jobs.test?.steps ?? [];
  const runs = steps.filter((step) => step.run?.includes('test:e2e'));

  it('TC-R1-98-01 the browser tests run in 4 parts, and a failed part does not stop the others', () => {
    expect(parts.map((g) => [g.group, g.e2e])).toEqual([
      ['e2e-pages', 'pages'],
      ['e2e-portal-1', 'portal'],
      ['e2e-portal-2', 'portal'],
      ['e2e-console', 'console'],
    ]);
    expect(wf.jobs.test?.strategy?.['fail-fast']).toBe(false);
  });

  it('TC-R1-98-02 the shards of the portal parts are complete, each 1 time', () => {
    // A missing shard would leave its tests out, and no check would fail.
    const portal = parts.filter((g) => g.e2e === 'portal');
    expect(portal.length).toBeGreaterThanOrEqual(2);
    expect(portal.map((g) => g.shard)).toEqual(
      portal.map((_, index) => `${String(index + 1)}/${String(portal.length)}`),
    );
    for (const g of groups.filter((x) => x.e2e !== 'portal')) expect(g.shard).toBeUndefined();
    const step = runs.find((st) => st.if === "matrix.e2e == 'portal'");
    expect(step?.env).toEqual({ SHARD: '${{ matrix.shard }}' });
  });

  it('TC-R1-98-03 each Playwright project with tests is in exactly 1 part', () => {
    const taken: string[] = [];
    for (const line of runs.flatMap(linesOf).filter((text) => text.includes('test:e2e'))) {
      const apps = [...line.matchAll(/--filter (\S+)/g)].map((match) => match[1]);
      const projects = [...line.matchAll(/--project=(\S+)/g)].map((match) => match[1]);
      for (const app of apps) {
        for (const project of projects) taken.push(`${String(app)}:${String(project)}`);
      }
    }
    const all = Object.entries(E2E_PROJECTS).flatMap(([app, projects]) =>
      projects.filter((name) => !/-(setup|teardown)$/.test(name)).map((name) => `${app}:${name}`),
    );
    expect(taken.sort()).toEqual(all.sort());
  });

  it('TC-R1-98-04 each part installs the browser and builds its apps before its tests', () => {
    const install = steps.findIndex((step) =>
      step.run?.includes('playwright install --with-deps chromium'),
    );
    expect(steps[install]?.if).toBe('matrix.e2e');
    expect(runs).toHaveLength(3);
    for (const step of runs) {
      expect(steps.indexOf(step)).toBeGreaterThan(install);
      const lines = linesOf(step);
      const test = lines.findIndex((line) => line.includes('test:e2e'));
      const build = lines.findIndex((line) => line.startsWith('pnpm turbo run build '));
      expect(build).toBeGreaterThanOrEqual(0);
      expect(test).toBeGreaterThan(build);
      const apps = [...(lines[test] ?? '').matchAll(/--filter (\S+)/g)].map((match) => match[1]);
      const built = [...(lines[build] ?? '').matchAll(/--filter=(\S+)/g)].map((match) => match[1]);
      expect(built).toEqual(apps);
    }
  });

  it('TC-R1-98-05 no retry and no `only`, and a shard always has whole files', () => {
    for (const app of Object.keys(E2E_PROJECTS)) {
      const config = readFileSync(`${repoRoot}apps/${app}/playwright.config.ts`, 'utf8');
      expect(config, app).toMatch(/^ {2}retries: 0,$/m);
      expect(config, app).toMatch(/^ {2}forbidOnly: true,$/m);
      // With fullyParallel, Playwright splits the tests of 1 file over the shards.
      expect(config, app).not.toContain('fullyParallel: true');
    }
  });

  it('TC-R1-98-06 the README names each test check and the number of all checks', () => {
    const readme = readFileSync(`${repoRoot}README.md`, 'utf8');
    for (const g of groups) expect(readme).toContain(`\`test (${g.group})\``);
    let checks = 0;
    for (const job of Object.values(wf.jobs)) {
      const matrix = job.strategy?.matrix;
      checks += matrix?.app?.length ?? matrix?.include?.length ?? 1;
    }
    expect(readme).toContain(`A pull request has ${String(checks)} checks`);
  });
});
