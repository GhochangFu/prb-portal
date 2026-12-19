// Writes a Markdown table of the test counts (JUnit reports) and the line coverage of each
// package. CI: node packages/repo-tests/src/test-summary.ts >> "$GITHUB_STEP_SUMMARY"
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface JunitCounts {
  tests: number;
  failures: number;
  errors: number;
  skipped: number;
}

// The attribute of each count, as a literal pattern (no RegExp made from a text).
const COUNT_PATTERNS: Record<keyof JunitCounts, RegExp> = {
  tests: /\stests="(\d+)"/,
  failures: /\sfailures="(\d+)"/,
  errors: /\serrors="(\d+)"/,
  skipped: /\sskipped="(\d+)"/,
};

// Sums the counts of each <testsuite> element. Vitest does not put `skipped` on the
// <testsuites> element, so the root element is not used.
export function countJunit(xml: string): JunitCounts {
  const counts: JunitCounts = { tests: 0, failures: 0, errors: 0, skipped: 0 };
  for (const [tag] of xml.matchAll(/<testsuite\s[^>]*>/g)) {
    for (const key of Object.keys(COUNT_PATTERNS) as (keyof JunitCounts)[]) {
      counts[key] += Number(COUNT_PATTERNS[key].exec(tag)?.[1] ?? 0);
    }
  }
  return counts;
}

export function summaryTable(root: string): string {
  const rows: string[] = [];
  for (const group of ['apps', 'packages']) {
    for (const name of readdirSync(join(root, group)).sort()) {
      const dir = join(group, name);
      const total: JunitCounts = { tests: 0, failures: 0, errors: 0, skipped: 0 };
      for (const file of [
        'reports/junit.xml',
        'reports/e2e-junit.xml',
        'reports/e2e-services-junit.xml',
      ]) {
        const path = join(root, dir, file);
        if (!existsSync(path)) continue;
        const counts = countJunit(readFileSync(path, 'utf8'));
        for (const key of Object.keys(total) as (keyof JunitCounts)[]) total[key] += counts[key];
      }
      const summary = join(root, dir, 'coverage/coverage-summary.json');
      const lines = existsSync(summary)
        ? `${String(
            (JSON.parse(readFileSync(summary, 'utf8')) as { total: { lines: { pct: number } } })
              .total.lines.pct,
          )} %`
        : '-';
      const failed = total.failures + total.errors;
      rows.push(
        `| ${dir} | ${String(total.tests)} | ${String(failed)} | ${String(total.skipped)} | ${lines} |`,
      );
    }
  }
  return [
    '## Tests and coverage',
    '',
    '| Package | Tests | Failed | Skipped | Line coverage |',
    '| ------- | ----- | ------ | ------- | ------------- |',
    ...rows,
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(summaryTable(fileURLToPath(new URL('../../../', import.meta.url))));
}
