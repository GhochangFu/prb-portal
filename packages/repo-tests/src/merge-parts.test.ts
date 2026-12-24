// The merge of the parts of a package whose tests run in more than 1 CI job (R1-123). The samples
// are real vitest runs of a small package, with the part configuration and the script of apps/api.
import { execFile } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listTestFiles, mergeParts, partFaults, readParts, type Part } from './merge-parts.js';
import { repoRoot } from './paths.js';

const VITEST = join(repoRoot, 'node_modules/vitest/vitest.mjs');
const API = join(repoRoot, 'apps/api');
const partConfig = readFileSync(join(API, 'vitest.part.config.ts'), 'utf8');
const apiScripts = (
  JSON.parse(readFileSync(join(API, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  }
).scripts;

// Below reports/: git, ESLint and Prettier ignore it, and the sample finds vitest there.
const samples: string[] = [];
function sampleDir(base: string): string {
  mkdirSync(join(base, 'reports'), { recursive: true });
  const dir = mkdtempSync(join(base, 'reports/sample-'));
  samples.push(dir);
  return dir;
}

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

// A run of node, with no setting of the vitest that runs this test.
function node(args: string[], cwd: string): Promise<{ code: number; output: string }> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(VITEST|TEST$|NODE_ENV$|NODE_V8)/.test(name)),
  );
  return new Promise((resolve) => {
    execFile(process.execPath, args, { cwd, env, maxBuffer: 2 ** 26 }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
      resolve({ code, output: stdout + stderr });
    });
  });
}

const functions = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
const source = (count: number): string =>
  functions(count)
    .map((i) => `export function f${String(i)}(): number {\n  return ${String(i)};\n}\n`)
    .join('');
const calls = (name: string, from: number, to: number): string =>
  functions(to)
    .slice(from)
    .map((i) => `  expect(${name}.f${String(i)}()).toBe(${String(i)});\n`)
    .join('');

// A package with 30 lines: 20 in own.ts (limit 95 %) and 10 in low.ts (limit of the package 80 %).
// The 2 test files cover the first `own` and the first `low` lines, each file one half.
async function makeSample(own: number, low: number): Promise<string> {
  const dir = sampleDir(join(repoRoot, 'packages/repo-tests'));
  write(join(dir, 'package.json'), '{ "name": "sample", "private": true, "type": "module" }');
  write(join(dir, 'src/own.ts'), source(20));
  write(join(dir, 'src/low.ts'), source(10));
  const halves = [
    [0, 10, 0, 2],
    [10, own, 2, low],
  ] as const;
  halves.forEach(([ownFrom, ownTo, lowFrom, lowTo], i) => {
    write(
      join(dir, `test/half-${String(i + 1)}.test.ts`),
      "import { expect, it } from 'vitest';\nimport * as own from '../src/own.js';\n" +
        `import * as low from '../src/low.js';\nit('half', () => {\n${calls('own', ownFrom, ownTo)}${calls('low', lowFrom, lowTo)}});\n`,
    );
  });
  write(
    join(dir, 'vitest.config.ts'),
    `import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 80, 'src/own.ts': { lines: 95 } },
    },
  },
});
`,
  );
  write(join(dir, 'vitest.part.config.ts'), partConfig);
  // The script of apps/api, with the options that ci.yml gives.
  const [command, ...args] = (apiScripts['test:ci:part'] ?? '').split(' ');
  expect(command).toBe('vitest');
  for (const i of ['1', '2']) {
    const run = await node(
      [VITEST, ...args, `--shard=${i}/2`, `--outputFile.blob=reports/blob-${i}-2.json`],
      dir,
    );
    // A part alone has a low coverage and passes.
    expect(run.code, run.output).toBe(0);
    cpSync(join(dir, 'reports'), join(dir, `parts/test-reports-sample-${i}/reports`), {
      recursive: true,
    });
    rmSync(join(dir, 'reports'), { recursive: true });
  }
  return dir;
}

const merge = async (dir: string, parts = join(dir, 'parts')) => {
  const { code, stdout, stderr } = await mergeParts(dir, parts);
  return { code, output: stdout + stderr };
};

afterAll(() => {
  for (const dir of samples) rmSync(dir, { recursive: true, force: true });
});

describe('the merged coverage of the parts', () => {
  // [own.ts lines, low.ts lines]: 24, 23 and 28 of 30 lines.
  let atLimits = '';
  let packageLow = '';
  let fileLow = '';
  beforeAll(async () => {
    [atLimits, packageLow, fileLow] = await Promise.all([
      makeSample(19, 5),
      makeSample(19, 4),
      makeSample(18, 10),
    ]);
  }, 120_000);

  it('TC-R1-123-06 exactly 80 % of the merged lines passes, less fails with the limit and the value', async () => {
    const [pass, fail] = await Promise.all([merge(atLimits), merge(packageLow)]);
    expect(pass.code, pass.output).toBe(0);
    const total = JSON.parse(
      readFileSync(join(atLimits, 'coverage/coverage-summary.json'), 'utf8'),
    ) as { total: { lines: { pct: number } } };
    expect(total.total.lines.pct).toBe(80);
    expect(fail.code).not.toBe(0);
    expect(fail.output).toMatch(/lines \(76\.66%\) does not meet global threshold \(80%\)/);
  });

  it('TC-R1-123-07 exactly 95 % of a file with its own limit passes, less fails with its name', async () => {
    const [pass, fail] = await Promise.all([merge(atLimits), merge(fileLow)]);
    expect(pass.code, pass.output).toBe(0);
    expect(fail.code).not.toBe(0);
    expect(fail.output).toMatch(/lines \(90%\) does not meet "src\/own\.ts" threshold \(95%\)/);
    expect(fail.output).not.toContain('global threshold');
  });

  it('TC-R1-123-09 a missing, double or empty part and no part fail, each with its message', async () => {
    const copy = (name: string, change: (dir: string) => void): string => {
      const dir = join(atLimits, name);
      cpSync(join(atLimits, 'parts'), dir, { recursive: true });
      change(dir);
      return dir;
    };
    const cases: [string, RegExp][] = [
      [
        copy('missing', (dir) => {
          rmSync(join(dir, 'test-reports-sample-2'), { recursive: true });
        }),
        /part 2\/2 is missing/,
      ],
      [
        copy('double', (dir) => {
          cpSync(join(dir, 'test-reports-sample-1'), join(dir, 'again'), { recursive: true });
        }),
        /part 1\/2 is there 2 times/,
      ],
      [
        copy('empty-blob', (dir) => {
          writeFileSync(join(dir, 'test-reports-sample-2/reports/blob-2-2.json'), '');
        }),
        /blob-2-2\.json is empty/,
      ],
      [
        copy('empty-junit', (dir) => {
          writeFileSync(join(dir, 'test-reports-sample-2/reports/junit.xml'), '');
        }),
        /half-[12]\.test\.ts ran 0 times/,
      ],
      [
        copy('none', (dir) => {
          for (const name of readdirSync(dir)) rmSync(join(dir, name), { recursive: true });
        }),
        /no part/,
      ],
    ];
    for (const [dir, message] of cases) {
      const run = await merge(atLimits, dir);
      expect(run.code, dir).not.toBe(0);
      expect(run.output).toMatch(message);
    }
    // The command of ci.yml gives the same message and exit code.
    const script = join(repoRoot, 'packages/repo-tests/src/merge-parts.ts');
    const command = await node([script, '.', 'missing'], atLimits);
    expect(command.code).toBe(1);
    expect(command.output).toContain('part 2/2 is missing');
  }, 60_000);
});

describe('the parts of a package', () => {
  const part = (index: number, count: number, files: string[]): Part => ({
    index,
    count,
    files,
    empty: [],
  });

  it('TC-R1-123-03 (pattern) a missing part, a double part and a wrong number are faults', () => {
    const files = ['a', 'b', 'c'];
    const good = [part(1, 3, ['a']), part(2, 3, ['b']), part(3, 3, ['c'])];
    expect(partFaults(good, files)).toEqual([]);
    expect(partFaults(good.slice(0, 2), files)).toContain('part 3/3 is missing');
    expect(partFaults([...good, part(1, 3, [])], files)).toContain('part 1/3 is there 2 times');
    expect(partFaults([part(1, 2, ['a']), part(2, 3, ['b', 'c'])], files)).toContain(
      'the parts do not have the same number of parts: 2, 3',
    );
  });

  it('TC-R1-123-04 (pattern) a test file that ran 0 or 2 times, or that is not known, is a fault', () => {
    const parts = [part(1, 2, ['a', 'b']), part(2, 2, ['b', 'x'])];
    expect(partFaults(parts, ['a', 'b', 'c'])).toEqual([
      'b ran 2 times',
      'c ran 0 times',
      'x ran, but vitest does not list it',
    ]);
    expect(readParts(join(repoRoot, 'packages/repo-tests/does-not-exist'))).toEqual([]);
  });

  it('TC-R1-123-04 each API test file is in exactly 1 part, also a new file', async () => {
    // The same file names and configurations, and 1 more test file. vitest reads no file to make
    // the list, so the files are empty.
    const real = await listTestFiles(API);
    expect(real.length).toBeGreaterThan(300);
    expect(real.filter((file) => file.startsWith('test/timing/'))).toEqual([]);
    const dir = sampleDir(API);
    for (const file of [...real, 'test/new-sample.test.ts', 'test/timing/main.test.ts']) {
      write(join(dir, file), '');
    }
    for (const file of ['package.json', 'vitest.config.ts', 'vitest.part.config.ts']) {
      cpSync(join(API, file), join(dir, file));
    }
    for (const [cwd, expected] of [
      [API, real],
      [dir, [...real, 'test/new-sample.test.ts']],
    ] as const) {
      const parts = await Promise.all(
        ['1/3', '2/3', '3/3'].map((shard) =>
          listTestFiles(cwd, ['--config', 'vitest.part.config.ts', `--shard=${shard}`]),
        ),
      );
      for (const files of parts) expect(files.length).toBeGreaterThan(50);
      expect(parts.flat().sort()).toEqual([...expected].sort());
    }
  }, 60_000);
});

interface VitestConfig {
  test: { coverage: Record<string, unknown> } & Record<string, unknown>;
}
const configOf = async (file: string): Promise<VitestConfig> =>
  ((await import(join(API, file))) as { default: VitestConfig }).default;

describe('the configuration of the API parts', () => {
  it('TC-R1-123-05 the merge uses the limits and the files of vitest.config.ts', async () => {
    // merge-parts.ts gives no other configuration to vitest, so vitest takes vitest.config.ts.
    const script = readFileSync(join(repoRoot, 'packages/repo-tests/src/merge-parts.ts'), 'utf8');
    expect(script).not.toContain('--config');
    expect(script).not.toContain('thresholds');
    const { coverage } = (await configOf('vitest.config.ts')).test;
    expect(coverage.thresholds).toEqual({
      lines: 80,
      'src/application/application-submit.service.ts': { lines: 95 },
      'src/application/application.store.ts': { lines: 95 },
      'src/application/application-edit.service.ts': { lines: 95 },
    });
    expect(coverage.include).toEqual(['src/**/*.ts']);
    expect(coverage.exclude).toEqual(['src/main.ts']);
  });

  it('TC-R1-123-12 a part differs from the whole run only in the limits and the coverage report', async () => {
    const whole = await configOf('vitest.config.ts');
    const part = await configOf('vitest.part.config.ts');
    expect(part.test).toEqual({
      ...whole.test,
      coverage: { ...whole.test.coverage, thresholds: {}, reporter: [] },
    });
    // No retry, no run without tests, no `only`, and no option that hides a failure.
    for (const name of ['retry', 'passWithNoTests', 'allowOnly', 'bail']) {
      expect(whole.test).not.toHaveProperty(name);
    }
    expect(apiScripts['test:ci:part']).toBe(
      'vitest run --config vitest.part.config.ts --coverage --reporter=default --reporter=junit --reporter=blob --outputFile.junit=reports/junit.xml',
    );
  });
});
