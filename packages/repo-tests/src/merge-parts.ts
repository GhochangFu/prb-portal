// Merges the reports of the parts of 1 package whose tests run in more than 1 CI job (R1-123), and
// checks the coverage limits of its vitest.config.ts on the merged coverage. Before the merge it
// checks that the parts are complete: each part 1 time, and each test file 1 time.
// CI: node packages/repo-tests/src/merge-parts.ts apps/api parts
//   parts/<artifact>/**/reports/blob-<i>-<n>.json  the blob report of part i of n
//   parts/<artifact>/**/reports/junit.xml          the junit report of the same part
import { spawnSync } from 'node:child_process';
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

// The test files that vitest selects in the package, relative to the package.
export function listTestFiles(packageDir: string, options: readonly string[] = []): string[] {
  const args = [VITEST, 'list', '--filesOnly', '--json', ...options];
  const run = spawnSync(process.execPath, args, {
    cwd: packageDir,
    encoding: 'utf8',
    maxBuffer: 2 ** 26,
  });
  if (run.status !== 0) throw new Error(`vitest list failed: ${run.stdout}${run.stderr}`);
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

function main(packageDir: string, partsDir: string): number {
  const faults = partFaults(readParts(partsDir), listTestFiles(packageDir));
  if (faults.length > 0) {
    console.error(`The parts of ${packageDir} are not complete:\n- ${faults.join('\n- ')}`);
    return 1;
  }
  // vitest reads each file of the folder as a blob report.
  const merged = join(packageDir, 'reports/blob');
  rmSync(merged, { recursive: true, force: true });
  mkdirSync(merged, { recursive: true });
  for (const blob of blobFiles(partsDir)) copyFileSync(blob, join(merged, basename(blob)));
  // The default configuration (vitest.config.ts) has the coverage limits.
  const options = ['--coverage', '--reporter=default', '--reporter=junit'];
  const run = spawnSync(
    process.execPath,
    [
      VITEST,
      'run',
      `--merge-reports=${merged}`,
      ...options,
      '--outputFile.junit=reports/junit.xml',
    ],
    { cwd: packageDir, stdio: 'inherit' },
  );
  return run.status ?? 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [packageDir, partsDir] = process.argv.slice(2);
  if (packageDir === undefined || partsDir === undefined) {
    console.error('Use: node merge-parts.ts <package directory> <directory of the parts>');
    process.exitCode = 2;
  } else {
    process.exitCode = main(resolve(packageDir), resolve(partsDir));
  }
}
