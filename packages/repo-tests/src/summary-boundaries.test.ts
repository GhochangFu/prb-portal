// R1-04 (design 6.4 rule 1): no decision uses the summaries. Only the code of packages/summary/src
// uses the tables candidate_summary and drive_statistic (and drive_statistic_run).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// R1-23 and R1-24 add their read-only files. Never a file of the rule engine, the application,
// payment, edit or verification code.
const READ_ONLY_FILES: readonly string[] = [];

const TABLES = ['candidate_summary', 'drive_statistic'];
const SUMMARY_SOURCE = 'packages/summary/src/';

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

function usesSummaryTables(file: string): boolean {
  const text = readFileSync(join(repoRoot, file), 'utf8');
  return TABLES.some((table) => text.includes(table));
}

describe('the users of the summary tables', () => {
  it('TC-R1-04-64 no file outside packages/summary/src uses the summaries', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);
    const outside = files.filter(
      (file) =>
        !file.startsWith(SUMMARY_SOURCE) &&
        !READ_ONLY_FILES.includes(file) &&
        usesSummaryTables(file),
    );
    expect(outside).toEqual([]);
    const inside = files.filter(
      (file) =>
        file.startsWith(SUMMARY_SOURCE) &&
        readFileSync(join(repoRoot, file), 'utf8').includes('candidate_summary'),
    );
    expect(inside.length).toBeGreaterThanOrEqual(1);
  });
});
