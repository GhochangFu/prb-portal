// Reads the parts of the CI job `test` for the tests of the workflow file (R1-01, R1-98, R1-123).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

export interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
}
// 1 entry of the matrix of the test job: a group of packages (`filter`), a part of the API suite
// (`api`), or a part of the browser tests (`e2e`, and `shard` for the portal).
export interface Group {
  group: string;
  filter?: string;
  api?: string;
  e2e?: string;
  shard?: string;
}
export interface Job {
  name?: string;
  needs?: string | string[];
  if?: string;
  'timeout-minutes'?: number;
  permissions?: Record<string, string>;
  services?: Record<string, { image: string }>;
  env?: Record<string, string>;
  strategy?: {
    'fail-fast'?: boolean;
    matrix?: { app?: string[]; include?: Group[] };
  };
  steps?: Step[];
}
export interface Workflow {
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

export function readWorkflow(): Workflow {
  return parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
}

export interface Package {
  name: string;
  dir: string;
  scripts: Record<string, string>;
}

// Each package of apps/* and packages/*, sorted by name.
export function packages(): Package[] {
  const found: Package[] = [];
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(`${repoRoot}${group}`, { withFileTypes: true })) {
      const dir = `${repoRoot}${group}/${entry.name}`;
      if (!entry.isDirectory() || !existsSync(`${dir}/package.json`)) continue;
      const { name, scripts = {} } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as {
        name: string;
        scripts?: Record<string, string>;
      };
      found.push({ name, dir, scripts });
    }
  }
  return found.sort((a, b) => (a.name < b.name ? -1 : 1));
}

// The name of each package that has a test:ci script.
export function testCiPackages(): string[] {
  return packages()
    .filter((pkg) => pkg.scripts['test:ci'] !== undefined)
    .map((pkg) => pkg.name);
}

// The packages that a filter of turbo selects. Only `--filter=<name>` (these packages) or only
// `--filter=!<name>` (all packages except these) are allowed: no paths, globs or `...`.
export function selected(filter: string, all: readonly string[]): string[] {
  const words = filter.split(/\s+/).filter((word) => word !== '');
  for (const word of words) {
    if (!/^--filter=!?(@prb\/)?[a-z][a-z0-9-]*$/.test(word)) throw new Error(`filter: ${word}`);
  }
  const names = words.map((word) => word.slice('--filter='.length));
  const out = names.filter((name) => name.startsWith('!'));
  if (out.length === 0) return [...names].sort();
  if (out.length !== names.length) throw new Error(`filter with 2 kinds of names: ${filter}`);
  return all.filter((name) => !out.includes(`!${name}`));
}

// The packages of each part of the test job that runs packages. A part of the API suite has `api`.
export function packagesOfParts(
  groups: readonly Group[],
  all: readonly string[],
): Record<string, string[]> {
  return Object.fromEntries(
    groups
      .filter((g) => g.e2e === undefined)
      .map((g) => [g.group, g.api === undefined ? selected(g.filter ?? '', all) : ['api']]),
  );
}
