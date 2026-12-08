// R1-04: the summary package has no dynamic SQL (design 16). The lint job of CI runs ESLint for
// @prb/summary (TC-R1-01-52); a lint run inside this test passed its time limit in the parallel
// run of all tests (main 5dd42db).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const FORBIDDEN = [
  'eslint-disable',
  'nosemgrep',
  'sql.raw',
  'sql.lit',
  'sql.id',
  'sql.ref',
  'sql.table',
  '.unsafe(',
];

describe('the summary package source', () => {
  it('TC-R1-04-70 (source) the summary package has no dynamic SQL', () => {
    const root = join(repoRoot, 'packages/summary/src');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts'))
      .map((name) => join(root, name));
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const word of FORBIDDEN) expect(text, `${file}: ${word}`).not.toContain(word);
    }
  });
});
