import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// The rule is a syntax rule: it needs no type information. So the samples are linted with the
// root config but without the TypeScript program (disableTypeChecked), and with one ESLint
// object for all samples. A typed lint builds the program of the whole package for the fixture
// file, which took most of the time of this test, and more when CI runs other tests at the same
// time (48 s in CI, over the 30 s limit). The full typed lint of the repository is the job lint.
const eslint = new ESLint({
  cwd: repoRoot,
  overrideConfig: { files: ['**/*.ts'], ...tseslint.configs.disableTypeChecked },
});

async function lintSample(code: string) {
  // A path inside the repository, so that the root config applies.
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
const POOL = 'declare const pool: { query(s: string, v?: unknown[]): unknown };\n';
const PG = 'declare const pg: { unsafe(s: string): unknown };\n';

describe('ESLint rule: no SQL text with values in it (design §16)', () => {
  it('TC-R1-01-41 refuses SQL text that is not a string literal in raw(), query() and unsafe()', async () => {
    const refused = [
      `${SQL}declare const id: string;\nsql.raw(\`select * from t where id = \${id}\`);\n`,
      `${DB}declare const col: string;\ndb.raw(\`select \${col} from t\`);\n`,
      `${SQL}declare const id: string;\nsql.raw('select * from t where id = ' + id);\n`,
      `${SQL}declare const text: string;\nsql.raw(text);\n`,
      `${POOL}declare const x: string;\npool.query(\`select \${x}\`);\n`,
      `${PG}declare const x: string;\npg.unsafe('select ' + x);\n`,
    ];
    for (const code of refused) {
      const errors = await lintSample(code);
      expect(
        errors.map((m) => m.ruleId),
        code,
      ).toEqual(['no-restricted-syntax']);
    }
    const accepted = [
      `${SQL}sql.raw('select 1');\n`,
      `${POOL}pool.query('select 1');\n`,
      `${POOL}declare const id: string;\npool.query('select * from t where id = $1', [id]);\n`,
    ];
    for (const code of accepted) {
      expect(await lintSample(code), code).toEqual([]);
    }
  });
});
