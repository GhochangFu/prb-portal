// The source files of the repository, for the source scans of the items.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

// Each .ts and .tsx file under a folder of the repository, relative to the repository root.
export function sourcesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

export function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// The code lines of a file (no comment lines), joined with a new line.
export function code(file: string): string {
  return codeLinesOf(text(file))
    .map((line) => line.text)
    .join('\n');
}

// The test-only packages (the worlds and the containers of the tests).
const TEST_PACKAGES = [
  'packages/test-world/src',
  'packages/testing/src',
  'packages/repo-tests/src',
];

// The non-test source files of apps/api/src and of each packages/*/src (not a test-only package).
export function productSources(): string[] {
  const packages = readdirSync(join(repoRoot, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `packages/${entry.name}/src`)
    .filter((dir) => {
      if (TEST_PACKAGES.includes(dir)) return false;
      try {
        return readdirSync(join(repoRoot, dir)).length > 0;
      } catch {
        return false;
      }
    });
  return ['apps/api/src', ...packages]
    .flatMap(sourcesOf)
    .filter((file) => !/\.(test|spec)\.tsx?$/.test(file) && !file.includes('/test-support/'));
}
