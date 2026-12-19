import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countJunit, summaryTable } from './test-summary.js';

const VITEST_JUNIT = `<?xml version="1.0" encoding="UTF-8" ?>
<testsuites name="vitest tests" tests="5" failures="1" errors="0" time="1.2">
  <testsuite name="a.test.ts" timestamp="x" hostname="h" tests="3" failures="0" errors="0" skipped="1" time="0.5">
    <testcase classname="a" name="one" time="0.1"></testcase>
  </testsuite>
  <testsuite name="b.test.ts" timestamp="x" hostname="h" tests="2" failures="1" errors="0" skipped="0" time="0.7">
    <testcase classname="b" name="two" time="0.1"></testcase>
  </testsuite>
</testsuites>`;

describe('test summary', () => {
  it('TC-R1-01-44 counts the skipped tests of each testsuite element', () => {
    expect(countJunit(VITEST_JUNIT)).toEqual({ tests: 5, failures: 1, errors: 0, skipped: 1 });
  });

  it('TC-R1-01-46 makes one row for each package with tests, failures, skipped and coverage', () => {
    const root = mkdtempSync(join(tmpdir(), 'summary-'));
    mkdirSync(join(root, 'apps/a/reports'), { recursive: true });
    mkdirSync(join(root, 'apps/a/coverage'), { recursive: true });
    mkdirSync(join(root, 'packages/b'), { recursive: true });
    writeFileSync(
      join(root, 'apps/a/reports/junit.xml'),
      '<testsuites tests="5">' +
        '<testsuite name="x" tests="3" failures="0" errors="0" skipped="1"></testsuite>' +
        '<testsuite name="y" tests="2" failures="1" errors="1" skipped="0"></testsuite>' +
        '</testsuites>',
    );
    writeFileSync(
      join(root, 'apps/a/reports/e2e-junit.xml'),
      '<testsuites tests="1"><testsuite name="z" tests="1" failures="0" skipped="0"></testsuite></testsuites>',
    );
    // The report of the browser tests that start containers (TC-R1-01-97).
    writeFileSync(
      join(root, 'apps/a/reports/e2e-services-junit.xml'),
      '<testsuites tests="4"><testsuite name="s" tests="4" failures="1" skipped="0"></testsuite></testsuites>',
    );
    writeFileSync(
      join(root, 'apps/a/coverage/coverage-summary.json'),
      JSON.stringify({ total: { lines: { pct: 91.5 } } }),
    );
    const table = summaryTable(root).split('\n');
    expect(table).toContain('| apps/a | 10 | 3 | 1 | 91.5 % |');
    expect(table).toContain('| packages/b | 0 | 0 | 0 | - |');
  });
});
