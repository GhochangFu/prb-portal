import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(path));
    else out.push(path);
  }
  return out;
}

const db = join(repoRoot, 'packages/db');

describe('db package files', () => {
  it('TC-R1-02-05 no password and no URL with a password in the db sources and migrations', () => {
    const migrationFiles = listFiles(join(db, 'migrations'));
    const sourceFiles = listFiles(join(db, 'src')).filter((f) => !f.endsWith('.test.ts'));
    expect(migrationFiles.length).toBeGreaterThan(0);
    expect(sourceFiles.length).toBeGreaterThan(0);
    for (const file of [...migrationFiles, ...sourceFiles]) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/password\s+'/i);
      expect(text, file).not.toMatch(/:\/\/[^\s/:@'"`]+:[^\s/@'"`]+@/);
    }
  });

  it(
    'TC-R1-02-60 the db package passes the SQL lint rule with no disable comment',
    { timeout: 180_000 },
    async () => {
      const files = ['src', 'test', 'migrations']
        .flatMap((d) => listFiles(join(db, d)))
        .filter((f) => !f.includes('/node_modules/'));
      expect(files.length).toBeGreaterThan(5);
      for (const file of files) {
        expect(readFileSync(file, 'utf8'), file).not.toContain('eslint-disable');
      }

      // Only the SQL rule, a syntax rule: no TypeScript program is built. A typed lint of all
      // of packages/db took minutes in CI and slowed the other tests of this package; the full
      // typed lint of the repository is the job lint.
      const eslint = new ESLint({
        cwd: repoRoot,
        overrideConfig: { files: ['**/*.ts'], ...tseslint.configs.disableTypeChecked },
        ruleFilter: ({ ruleId }) => ruleId === 'no-restricted-syntax',
      });
      const results = await eslint.lintFiles(['packages/db/src', 'packages/db/test']);
      expect(results.length).toBeGreaterThan(5);
      expect(results.reduce((sum, r) => sum + r.errorCount, 0)).toBe(0);

      const exempt: string[] = [];
      for (const file of files.filter((f) => f.endsWith('.ts'))) {
        const config = (await eslint.calculateConfigForFile(file)) as {
          rules?: Record<string, unknown>;
        };
        const rule = config.rules?.['no-restricted-syntax'];
        const severity: unknown = Array.isArray(rule) ? (rule[0] as unknown) : rule;
        if (severity !== 2 && severity !== 'error') exempt.push(relative(repoRoot, file));
      }
      expect(exempt).toEqual(['packages/db/src/migration-sql.ts']);

      const sqlFile = readFileSync(join(db, 'src/migration-sql.ts'), 'utf8');
      expect(sqlFile.match(/\.raw\(/g)).toHaveLength(1);
      expect(sqlFile).not.toMatch(/\.query\(|\.unsafe\(/);
      expect(sqlFile.split('\n').length).toBeLessThanOrEqual(30);
    },
  );
});
