import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

async function lintSample(code: string) {
  const eslint = new ESLint({ cwd: repoRoot });
  // A path inside the repository, so that the root config and the TypeScript project apply.
  const [result] = await eslint.lintText(code, {
    filePath: `${repoRoot}packages/repo-tests/src/lint-fixture.ts`,
  });
  const messages = result?.messages ?? [];
  // A parse error would hide the rule, so the test fails on it.
  expect(messages.filter((m) => m.fatal)).toEqual([]);
  // All errors of all rules: the sample must give only the expected error.
  return messages.filter((m) => m.severity === 2);
}

const SQL = 'declare const sql: { raw(s: string): unknown };\n';
const DB = 'declare const db: { raw(s: string): unknown };\n';

describe('ESLint rule: no SQL text with values in it (design §16)', () => {
  it('TC-R1-01-41 refuses a template literal in .raw() and accepts a constant string', async () => {
    const first = await lintSample(
      `${SQL}declare const id: string;\nsql.raw(\`select * from t where id = \${id}\`);\n`,
    );
    const second = await lintSample(
      `${DB}declare const col: string;\ndb.raw(\`select \${col} from t\`);\n`,
    );
    const third = await lintSample(`${SQL}sql.raw('select 1');\n`);
    expect(first.map((m) => m.ruleId)).toEqual(['no-restricted-syntax']);
    expect(second.map((m) => m.ruleId)).toEqual(['no-restricted-syntax']);
    expect(third).toEqual([]);
  });
});
