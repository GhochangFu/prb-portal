// R1-08 (design §5.1, §16): only the code of packages/duplicates/src has SQL for the tables
// duplicate_entry, candidate_link and duplicate_check_work. The duplicate package and the
// duplicate routes of the API use only parameters: no raw SQL text, no dynamic name and no
// console output. The duplicate package does not read the profile table.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const DUPLICATES_SOURCE = 'packages/duplicates/src/';
const API_SOURCE = 'apps/api/src/duplicate/';
const STORE_FILE = 'packages/duplicates/src/store.ts';
const TABLES = ['duplicate_entry', 'candidate_link', 'duplicate_check_work'];
const FORBIDDEN = [
  'sql.raw',
  'sql.lit',
  'sql.id',
  'sql.ref',
  'sql.table',
  '.unsafe(',
  'console.log',
];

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

describe('the users of the duplicate tables', () => {
  it('TC-R1-08-35 (source) only packages/duplicates/src has SQL for the 3 tables, and it has no raw SQL', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);
    expect(existsSync(join(repoRoot, STORE_FILE))).toBe(true);

    for (const table of TABLES) {
      const withTable = filesWith(files, table);
      expect(
        withTable.filter((file) => !file.startsWith(DUPLICATES_SOURCE)),
        table,
      ).toEqual([]);
      expect(withTable, table).toContain(STORE_FILE);
    }

    const own = files.filter(
      (file) => file.startsWith(DUPLICATES_SOURCE) || file.startsWith(API_SOURCE),
    );
    expect(own.some((file) => file.startsWith(API_SOURCE))).toBe(true);
    const unsafe = own.flatMap((file) => {
      const text = readFileSync(join(repoRoot, file), 'utf8');
      return FORBIDDEN.filter((word) => text.includes(word)).map((word) => `${file}: ${word}`);
    });
    expect(unsafe).toEqual([]);

    const profile = files
      .filter((file) => file.startsWith(DUPLICATES_SOURCE))
      .filter((file) => readFileSync(join(repoRoot, file), 'utf8').includes('candidate_profile'));
    expect(profile).toEqual([]);
  });
});

// R1-26 (design §16, legacy 1): the read functions of the queue (the store, the summary read
// functions and the API module) use only parameters.
const QUEUE_GROUPS = [STORE_FILE, 'packages/summary/src/read.ts', API_SOURCE];
const DYNAMIC = [
  'sql.raw(',
  'sql.lit(',
  'sql.ref(',
  'sql.id(',
  'sql.table(',
  'sql.join(',
  '.unsafe(',
];
const SQL_START = /[`'"]\s*(select|insert|update|delete|with)\b/i;
const SQL_TAG = /sql(<[^>]*>)?`\s*(select|insert|update|delete|with)\b/i;
// The end of a type argument of the sql tag on more than 1 line: `}>\`select`.
const SQL_TAG_END = /^\s*\}>`\s*(select|insert|update|delete|with)\b/i;

describe('the read functions of the duplicate queue', () => {
  it('TC-R1-26-06 the read functions of the queue use only parameters', () => {
    const files = sourceFiles().filter((file) =>
      QUEUE_GROUPS.some((group) => (group.endsWith('/') ? file.startsWith(group) : file === group)),
    );
    expect(files).toContain(STORE_FILE);
    expect(files).toContain('packages/summary/src/read.ts');
    expect(files).toContain(`${API_SOURCE}duplicate.service.ts`);

    const dynamic = files.flatMap((file) => {
      const text = readFileSync(join(repoRoot, file), 'utf8');
      return DYNAMIC.filter((word) => text.includes(word)).map((word) => `${file}: ${word}`);
    });
    expect(dynamic).toEqual([]);

    const summaryText = files
      .filter((file) => file.startsWith(API_SOURCE))
      .concat(sourceFiles().filter((file) => file.startsWith(DUPLICATES_SOURCE)))
      .filter((file) =>
        codeLinesOf(readFileSync(join(repoRoot, file), 'utf8')).some(({ text }) =>
          text.includes('candidate_summary'),
        ),
      );
    expect(summaryText).toEqual([]);

    const outsideTag = files.flatMap((file) =>
      codeLinesOf(readFileSync(join(repoRoot, file), 'utf8'))
        .filter(({ text }) => SQL_START.test(text))
        .filter(({ text }) => !SQL_TAG.test(text) && !SQL_TAG_END.test(text))
        .map(({ line, text }) => `${file}:${String(line)}: ${text.trim()}`),
    );
    expect(outsideTag).toEqual([]);

    const service = readFileSync(join(repoRoot, `${API_SOURCE}duplicate.service.ts`), 'utf8');
    expect(service).toContain('hasApplicationIn(');
    expect(service).toContain('countEntries(');
  });
});
