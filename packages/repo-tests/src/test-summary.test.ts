import { describe, expect, it } from 'vitest';
import { countJunit } from './test-summary.js';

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
});
