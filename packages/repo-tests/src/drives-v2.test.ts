// R1-61 Task 6 (design §16, 00-summary §5.7): the 9 new files of `drives/` (the `v2` files of
// the 3 drives of 2024) hold no secret, no SQL text, no procedure name and no mobile number, and
// the CI secret scan has no allow-list entry for them. Prettier runs in `pnpm format:check`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const V2_FILES = ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'].flatMap((code) =>
  ['v2.json', 'v2.candidates.json', 'v2.report.json'].map((name) => `drives/${code}/${name}`),
);

// The patterns of drives-files.test.ts.
const SECRET_KEY = /password|secret|token|apikey|checksumkey|connectionstring|procedure|sql/i;
const SQL_TEXT = /\b(select|insert|update|delete|exec)\b.*\b(from|into|set)\b/i;
const PROCEDURE = /Get_Validate/;
const MOBILE = /\b[6-9]\d{9}\b/;

// Each key and each text or number value of a JSON value.
function walk(value: unknown, keys: string[] = [], leaves: string[] = []): [string[], string[]] {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, keys, leaves);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      keys.push(key);
      walk(item, keys, leaves);
    }
  } else if (typeof value === 'string' || typeof value === 'number') {
    leaves.push(String(value));
  }
  return [keys, leaves];
}

describe('TC-R1-61-77 file rules of drives/ for the new files', () => {
  it('TC-R1-61-77 no secret key, no SQL text, no procedure name, no mobile number', () => {
    expect(V2_FILES).toHaveLength(9);
    for (const file of V2_FILES) {
      const path = join(repoRoot, file);
      expect(existsSync(path), file).toBe(true);
      const [keys, leaves] = walk(JSON.parse(readFileSync(path, 'utf8')));
      expect(keys.length, file).toBeGreaterThan(0);
      expect(
        keys.filter((key) => SECRET_KEY.test(key)),
        file,
      ).toEqual([]);
      expect(
        leaves.filter((text) => SQL_TEXT.test(text) || PROCEDURE.test(text) || MOBILE.test(text)),
        file,
      ).toEqual([]);
    }
  });

  it('TC-R1-61-77 the secret scan has no allow-list entry for the v2 files', () => {
    const config = readFileSync(join(repoRoot, '.gitleaks.toml'), 'utf8');
    const entries = [...config.matchAll(/'''([^']*)'''/g)].map((match) => match[1] ?? '');
    for (const entry of entries) {
      expect(entry).not.toContain('v2');
      const pattern = new RegExp(entry);
      expect(
        V2_FILES.filter((file) => pattern.test(file)),
        entry,
      ).toEqual([]);
    }
    const ignored = readFileSync(join(repoRoot, '.gitleaksignore'), 'utf8').split('\n');
    expect(ignored.filter((line) => line.includes('v2'))).toEqual([]);
  });
});
