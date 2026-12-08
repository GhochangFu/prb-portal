// R1-07 (design §5.1, §16): only the code of packages/staff/src has SQL for the staff tables
// staff_account, staff_permission_grant and staff_recovery_code. The staff package uses only
// parameters: no raw SQL text and no dynamic name.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const STAFF_SOURCE = 'packages/staff/src/';
const STORE_FILE = 'packages/staff/src/store.ts';
// The redaction list of the audit trigger names the tables staff_account and staff_recovery_code.
const REDACTION_FILE = 'packages/db/src/audit-triggers.ts';
const TABLES = ['staff_account', 'staff_permission_grant', 'staff_recovery_code'];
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

// The files with the word in a code line (codeLinesOf): a comment is not SQL.
function filesWith(files: readonly string[], word: string): string[] {
  return files.filter((file) =>
    codeLinesOf(readFileSync(join(repoRoot, file), 'utf8')).some(({ text }) => text.includes(word)),
  );
}

describe('the users of the staff tables', () => {
  it('TC-R1-07-07 (boundary) only packages/staff/src has SQL for the staff tables', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);
    expect(existsSync(join(repoRoot, STORE_FILE))).toBe(true);

    const allowed = (file: string): boolean =>
      file.startsWith(STAFF_SOURCE) || file === REDACTION_FILE;
    for (const table of TABLES) {
      const withTable = filesWith(files, table);
      expect(withTable.filter((file) => !allowed(file))).toEqual([]);
      expect(withTable).toContain(STORE_FILE);
    }

    // No raw SQL text and no dynamic name in the staff package.
    const staff = files.filter((file) => file.startsWith(STAFF_SOURCE));
    const unsafe = staff.flatMap((file) => {
      const text = readFileSync(join(repoRoot, file), 'utf8');
      return UNSAFE_SQL.filter((word) => text.includes(word)).map((word) => `${file}: ${word}`);
    });
    expect(unsafe).toEqual([]);
  });
});
