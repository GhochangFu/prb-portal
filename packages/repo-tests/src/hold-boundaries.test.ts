// R1-68 (design §5.1, §16; conflict C1 of the item plan): only the code of packages/holds/src has
// SQL for the tables application_hold and hold_check_work (the work table: only
// packages/holds/src/work.ts). The hold package and the hold routes of the API use only
// parameters: no raw SQL text, no dynamic name and no console output. The hold package does not
// read the links or the profiles (it reads the links only with linkedAccountsOf of R1-08) and has
// no Kysely insert.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const HOLDS_SOURCE = 'packages/holds/src/';
const API_SOURCE = 'apps/api/src/hold/';
const STORE_FILE = 'packages/holds/src/store.ts';
const WORK_FILE = 'packages/holds/src/work.ts';
const FORBIDDEN = [
  'sql.raw',
  'sql.lit',
  'sql.id',
  'sql.ref',
  'sql.table',
  '.unsafe(',
  'console.log',
];
const NOT_IN_HOLDS = ['candidate_link', 'candidate_profile', 'insertInto('];

// The .ts files (not .test.ts) of each folder `src` of apps/* and packages/*, relative to the
// repository root, with / as separator.
function sourceFiles(): string[] {
  const files: string[] = [];
  for (const group of ['apps', 'packages']) {
    for (const name of readdirSync(join(repoRoot, group))) {
      const src = join(repoRoot, group, name, 'src');
      if (!existsSync(src)) continue;
      for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
        if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
        files.push(relative(repoRoot, join(src, file)).split('\\').join('/'));
      }
    }
  }
  return files;
}

// The files with the word in a code line (codeLinesOf): a comment is not SQL.
function filesWith(files: readonly string[], word: string): string[] {
  return files.filter((file) =>
    codeLinesOf(readFileSync(join(repoRoot, file), 'utf8')).some(({ text }) => text.includes(word)),
  );
}

describe('the users of the hold tables', () => {
  it('TC-R1-68-08 (source) only packages/holds/src has SQL for application_hold and hold_check_work, and it has no raw SQL', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);

    const hold = filesWith(files, 'application_hold');
    expect(hold.filter((file) => !file.startsWith(HOLDS_SOURCE))).toEqual([]);
    expect(hold).toContain(STORE_FILE);

    // Task 7 of the item plan adds work.ts.
    expect(filesWith(files, 'hold_check_work')).toEqual(
      existsSync(join(repoRoot, WORK_FILE)) ? [WORK_FILE] : [],
    );

    const own = files.filter(
      (file) => file.startsWith(HOLDS_SOURCE) || file.startsWith(API_SOURCE),
    );
    expect(own.length).toBeGreaterThan(2);
    // Task 9 of the item plan adds the API module.
    if (existsSync(join(repoRoot, API_SOURCE))) {
      expect(own.some((file) => file.startsWith(API_SOURCE))).toBe(true);
    }
    const unsafe = own.flatMap((file) => {
      const text = readFileSync(join(repoRoot, file), 'utf8');
      return FORBIDDEN.filter((word) => text.includes(word)).map((word) => `${file}: ${word}`);
    });
    expect(unsafe).toEqual([]);

    const outside = files
      .filter((file) => file.startsWith(HOLDS_SOURCE))
      .flatMap((file) => {
        const text = readFileSync(join(repoRoot, file), 'utf8');
        return NOT_IN_HOLDS.filter((word) => text.includes(word)).map((word) => `${file}: ${word}`);
      });
    expect(outside).toEqual([]);
  });
});
