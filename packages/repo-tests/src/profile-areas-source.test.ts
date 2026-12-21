// R1-87: the list of the hill subdivisions is a value of the drive file, not code (rules are
// data, design §8.2). No source file of the packages that make the area value or show it has a
// master code of the fixture list, the field ID of the fixture or the field `bengali`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const DIRS = ['packages/eligibility/src', 'packages/application/src', 'apps/api/src'];

const FORBIDDEN = [
  "'55'",
  '"55"',
  "'56'",
  '"56"',
  "'58'",
  '"58"',
  "'68'",
  '"68"',
  'hill_area',
  'bengali',
];

// Each source file under a folder of the repository, relative to the repository root.
function sourcesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

describe('R1-87 the sources have no list of the drive file', () => {
  it('TC-R1-87-11 (repo) no source file has a master code of the list or the field IDs', () => {
    const files = DIRS.flatMap(sourcesOf);
    expect(files.length).toBeGreaterThan(10);
    const found = files.flatMap((file) => {
      const source = readFileSync(join(repoRoot, file), 'utf8');
      return FORBIDDEN.filter((text) => source.includes(text)).map((text) => `${file}: ${text}`);
    });
    expect(found).toStrictEqual([]);
  });
});
