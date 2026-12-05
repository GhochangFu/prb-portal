// Writes a Markdown table of the test counts (JUnit) and the line coverage of each package.
// Usage: node .github/scripts/test-summary.mjs >> "$GITHUB_STEP_SUMMARY"
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const rows = [];
for (const group of ['apps', 'packages']) {
  for (const name of readdirSync(group).sort()) {
    const dir = join(group, name);
    const counts = { tests: 0, failures: 0, errors: 0, skipped: 0 };
    for (const file of ['reports/junit.xml', 'reports/e2e-junit.xml']) {
      const path = join(dir, file);
      if (!existsSync(path)) continue;
      const head = /<testsuites[^>]*>/.exec(readFileSync(path, 'utf8'))?.[0] ?? '';
      for (const key of Object.keys(counts)) {
        counts[key] += Number(new RegExp(`\\b${key}="(\\d+)"`).exec(head)?.[1] ?? 0);
      }
    }
    const summary = join(dir, 'coverage/coverage-summary.json');
    const lines = existsSync(summary)
      ? `${JSON.parse(readFileSync(summary, 'utf8')).total.lines.pct} %`
      : '-';
    rows.push(
      `| ${dir} | ${counts.tests} | ${counts.failures + counts.errors} | ${counts.skipped} | ${lines} |`,
    );
  }
}
console.log('## Tests and coverage\n');
console.log('| Package | Tests | Failed | Skipped | Line coverage |');
console.log('| ------- | ----- | ------ | ------- | ------------- |');
console.log(rows.join('\n'));
