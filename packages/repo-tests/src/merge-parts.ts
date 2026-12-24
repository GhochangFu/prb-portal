// Merges the reports of the parts of 1 package whose tests run in more than 1 CI job (R1-123), and
// checks the coverage limits of its vitest.config.ts on the merged coverage. Before the merge it
// checks that the parts are complete: each part 1 time, and each test file 1 time.
// CI: node packages/repo-tests/src/merge-parts.ts apps/api parts
//   parts/<artifact>/**/reports/blob-<i>-<n>.json  the blob report of part i of n
//   parts/<artifact>/**/reports/junit.xml          the junit report of the same part
import { execFile } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VITEST = fileURLToPath(new URL('../../../node_modules/vitest/vitest.mjs', import.meta.url));
const BLOB = /^blob-(\d+)-(\d+)\.json$/;

export interface Part {
  index: number;
  count: number;
  // The test files of the junit report, relative to the package.
  files: string[];
  // The names of the reports with no content.
  empty: string[];
}

function blobFiles(partsDir: string): string[] {
  if (!existsSync(partsDir)) return [];
  return readdirSync(partsDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => BLOB.test(basename(file)))
    .map((file) => join(partsDir, file))
    .sort();
}

export function readParts(partsDir: string): Part[] {
  return blobFiles(partsDir).map((blob) => {
    const [, index, count] = BLOB.exec(basename(blob)) ?? [];
    const junit = join(dirname(blob), 'junit.xml');
    const xml = existsSync(junit) ? readFileSync(junit, 'utf8') : '';
    return {
      index: Number(index),
      count: Number(count),
      files: [...xml.matchAll(/<testsuite\s[^>]*?\bname="([^"]+)"/g)].map((m) => m[1] ?? ''),
      empty: statSync(blob).size === 0 ? [basename(blob)] : [],
    };
  });
}

export interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

// 1 run of vitest in the package.
function vitest(args: readonly string[], packageDir: string): Promise<Run> {
  const options = { cwd: packageDir, maxBuffer: 2 ** 28 };
  return new Promise((done) => {
    execFile(process.execPath, [VITEST, ...args], options, (error, stdout, stderr) => {
      // A run that a signal stopped has no exit code: it failed.
      const code = typeof error?.code === 'number' ? error.code : 1;
      done({ code: error === null ? 0 : code, stdout, stderr });
    });
  });
}

// The test files that vitest selects in the package, relative to the package.
export async function listTestFiles(
  packageDir: string,
  options: readonly string[] = [],
): Promise<string[]> {
  const run = await vitest(['list', '--filesOnly', '--json', ...options], packageDir);
  if (run.code !== 0) throw new Error(`vitest list failed: ${run.stdout}${run.stderr}`);
  const files = JSON.parse(run.stdout) as { file: string }[];
  return files.map(({ file }) => relative(packageDir, file)).sort();
}

// The faults of the parts, as messages. No fault: an empty list.
export function partFaults(parts: readonly Part[], expected: readonly string[]): string[] {
  if (parts.length === 0) return ['there is no part'];
  const faults: string[] = [];
  const counts = [...new Set(parts.map((part) => part.count))].sort((a, b) => a - b);
  if (counts.length > 1) {
    faults.push(`the parts do not have the same number of parts: ${counts.join(', ')}`);
  }
  const count = Math.max(...counts);
  for (let index = 1; index <= count; index += 1) {
    const times = parts.filter((part) => part.index === index).length;
    const name = `part ${String(index)}/${String(count)}`;
    if (times === 0) faults.push(`${name} is missing`);
    if (times > 1) faults.push(`${name} is there ${String(times)} times`);
  }
  for (const file of parts.flatMap((part) => part.empty)) faults.push(`${file} is empty`);
  const ran = new Map<string, number>();
  for (const file of parts.flatMap((part) => part.files)) ran.set(file, (ran.get(file) ?? 0) + 1);
  for (const file of expected) {
    const times = ran.get(file) ?? 0;
    if (times !== 1) faults.push(`${file} ran ${String(times)} times`);
    ran.delete(file);
  }
  for (const file of ran.keys()) faults.push(`${file} ran, but vitest does not list it`);
  return faults;
}

export async function mergeParts(packageDir: string, partsDir: string): Promise<Run> {
  const faults = partFaults(readParts(partsDir), await listTestFiles(packageDir));
  if (faults.length > 0) {
    const stderr = `The parts of ${packageDir} are not complete:\n- ${faults.join('\n- ')}\n`;
    return { code: 1, stdout: '', stderr };
  }
  // vitest reads each file of the folder as a blob report.
  const merged = join(packageDir, 'reports/blob');
  rmSync(merged, { recursive: true, force: true });
  mkdirSync(merged, { recursive: true });
  for (const blob of blobFiles(partsDir)) copyFileSync(blob, join(merged, basename(blob)));
  // The default configuration (vitest.config.ts) has the coverage limits.
  const reporters = ['--reporter=default', '--reporter=junit'];
  return vitest(
    [
      'run',
      `--merge-reports=${merged}`,
      '--coverage',
      ...reporters,
      '--outputFile.junit=reports/junit.xml',
    ],
    packageDir,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [packageDir = '', partsDir = ''] = process.argv.slice(2);
  const run = await mergeParts(resolve(packageDir), resolve(partsDir));
  process.stdout.write(run.stdout);
  process.stderr.write(run.stderr);
  process.exitCode = run.code;
}
