// Runs the age vectors (tc-45.json to tc-53.json and tc-70.json) with dist/index.js and prints the results as
// JSON. TC-R1-09-54 starts this script in a new Node process for each value of TZ. The clock of
// the process is fixed to 2024-01-01T23:30:00-08:00 before the engine is loaded.
import { readFileSync } from 'node:fs';

const RealDate = Date;
const FIXED = RealDate.parse('2024-01-01T23:30:00-08:00');

class FixedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) {
      super(FIXED);
    } else {
      super(...args);
    }
  }

  static now() {
    return FIXED;
  }
}
globalThis.Date = FixedDate;

const { parseRuleConfig, evaluateApplication } = await import('../../dist/index.js');

const results = [];
for (const n of [45, 46, 47, 48, 49, 50, 51, 52, 53, 70]) {
  const file = new URL(`../../test-vectors/tc-${String(n)}.json`, import.meta.url);
  const vectors = JSON.parse(readFileSync(file, 'utf8'));
  for (const vector of vectors) {
    const parsed = parseRuleConfig(vector.config);
    let actual;
    if (!parsed.ok) {
      actual = { parse: parsed };
    } else if (!('result' in vector.expected)) {
      actual = { parse: { ok: true } };
    } else {
      actual = { parse: { ok: true }, result: evaluateApplication(parsed.config, vector.values) };
    }
    results.push({ id: vector.id, actual });
  }
}

process.stdout.write(
  JSON.stringify({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, results }),
);
