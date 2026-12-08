// R1-06 (owner answer Q2, legacy problem 10): only the code of packages/accounts/src has SQL for
// the table candidate_account, and only its directory calls candidate_has_mobile. The store and
// the directory use only parameters: no raw SQL text and no dynamic name.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const ACCOUNTS_SOURCE = 'packages/accounts/src/';
const DIRECTORY_FILE = 'packages/accounts/src/directory.ts';
// The redaction list of the audit trigger names the table and the column password_hash.
const REDACTION_FILE = 'packages/db/src/audit-triggers.ts';
// Pre-flight ruling B1: the test seed of @prb/test-world (a test-only package) inserts 1 account.
// Only the function seedCandidateAccount of the file can have the table name.
const SEED_FILE = 'packages/test-world/src/seed.ts';
const SEED_FUNCTION = 'export async function seedCandidateAccount(';
const UNSAFE_SQL = ['sql.raw', 'sql.lit', 'sql.id', 'sql.ref', 'sql.table', '.unsafe('];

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

// The code lines of the file (codeLinesOf): a comment is not SQL.
function codeLines(file: string): { line: number; text: string }[] {
  return codeLinesOf(readFileSync(join(repoRoot, file), 'utf8'));
}

function filesWith(files: readonly string[], word: string): string[] {
  return files.filter((file) => codeLines(file).some(({ text }) => text.includes(word)));
}

// The first and the last line number of the function seedCandidateAccount.
function seedFunctionLines(): { first: number; last: number } {
  const lines = readFileSync(join(repoRoot, SEED_FILE), 'utf8').split('\n');
  const start = lines.findIndex((text) => text.startsWith(SEED_FUNCTION));
  expect(start).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((text, index) => index > start && text === '}');
  expect(end).toBeGreaterThan(start);
  return { first: start + 1, last: end + 1 };
}

// The packages (apps/* and packages/*) that have @prb/test-world in `dependencies`.
function productionUsersOfTestWorld(): string[] {
  const users: string[] = [];
  for (const group of ['apps', 'packages']) {
    for (const name of readdirSync(join(repoRoot, group))) {
      const file = join(repoRoot, group, name, 'package.json');
      if (!existsSync(file)) continue;
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
        dependencies?: Record<string, string>;
      };
      if (manifest.dependencies?.['@prb/test-world'] !== undefined) users.push(`${group}/${name}`);
    }
  }
  return users;
}

describe('the users of candidate_account', () => {
  it('TC-R1-06-67 (support) the comment filter drops only // lines and /* */ blocks', () => {
    const source = [
      '// candidate_account in a line comment',
      '/* candidate_account in a block',
      ' * candidate_account in the block',
      ' */',
      '/** a doc comment */ const a = 1;',
      'const b = 2',
      '  * candidate_account;',
      "const c = 'candidate_account'; // a trailing comment",
      '/* 1 line */',
    ].join('\n');
    expect(codeLinesOf(source)).toEqual([
      { line: 5, text: 'const a = 1;' },
      { line: 6, text: 'const b = 2' },
      { line: 7, text: '* candidate_account;' },
      { line: 8, text: "const c = 'candidate_account'; // a trailing comment" },
    ]);
  });

  it('TC-R1-06-67 (boundary) only packages/accounts/src has SQL for candidate_account', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);
    expect(existsSync(join(repoRoot, DIRECTORY_FILE))).toBe(true);

    // The table name.
    const allowed = (file: string): boolean =>
      file.startsWith(ACCOUNTS_SOURCE) || file === REDACTION_FILE || file === SEED_FILE;
    const withTable = filesWith(files, 'candidate_account');
    expect(withTable.filter((file) => !allowed(file))).toEqual([]);
    expect(withTable.filter((file) => file.startsWith(ACCOUNTS_SOURCE)).length).toBeGreaterThan(0);

    // The seed: only inside seedCandidateAccount, and @prb/test-world is a test-only package.
    const seed = seedFunctionLines();
    const seedLines = codeLines(SEED_FILE).filter(({ text }) => text.includes('candidate_account'));
    expect(seedLines.length).toBeGreaterThan(0);
    for (const { line } of seedLines) {
      expect(line).toBeGreaterThan(seed.first);
      expect(line).toBeLessThan(seed.last);
    }
    expect(productionUsersOfTestWorld()).toEqual([]);

    // The function of the directory login.
    expect(filesWith(files, 'candidate_has_mobile')).toEqual([DIRECTORY_FILE]);

    // No raw SQL text and no dynamic name in the accounts package.
    const accounts = files.filter((file) => file.startsWith(ACCOUNTS_SOURCE));
    const unsafe = accounts.flatMap((file) => {
      const text = readFileSync(join(repoRoot, file), 'utf8');
      return UNSAFE_SQL.filter((word) => text.includes(word)).map((word) => `${file}: ${word}`);
    });
    expect(unsafe).toEqual([]);
  });
});
