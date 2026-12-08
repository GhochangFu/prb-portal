/**
 * Writes the vector files from `VECTORS`: 1 file for each test case, `tc-<nn>.json`. Run it with
 * `pnpm --filter @prb/rules vectors:write` after a change of `vector-source.ts`.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { VECTORS } from './vector-source.js';
import type { Vector } from './vectors.js';

const DIR = fileURLToPath(new URL('../../test-vectors/', import.meta.url));

it('writes 1 vector file for each test case', () => {
  const files = new Map<string, Vector[]>();
  for (const vector of VECTORS) {
    const name = `tc-${vector.tc.slice(-2)}.json`;
    const list = files.get(name) ?? [];
    list.push(vector);
    files.set(name, list);
  }
  mkdirSync(DIR, { recursive: true });
  for (const name of readdirSync(DIR)) {
    if (name.endsWith('.json')) {
      rmSync(join(DIR, name));
    }
  }
  for (const [name, list] of files) {
    writeFileSync(join(DIR, name), `${JSON.stringify(list, null, 2)}\n`);
  }
  expect(readdirSync(DIR).filter((name) => name.endsWith('.json'))).toHaveLength(files.size);
});
