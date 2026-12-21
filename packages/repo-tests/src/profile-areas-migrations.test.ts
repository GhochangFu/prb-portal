// R1-87 needs no migration (lead decision L7): the rules are JSON text in
// drive_config_version.content and prb_app already reads the master tables.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const MIGRATIONS = join(repoRoot, 'packages/db/migrations');

/** The highest numbers of `main` at the time of the plan (a7e47d3e). */
const HIGHEST = { central: 29, drive: 18 } as const;

function filesOf(kind: 'central' | 'drive'): string[] {
  return readdirSync(join(MIGRATIONS, kind)).filter((name) => name.endsWith('.sql'));
}

function highestOf(files: readonly string[]): number {
  return Math.max(...files.map((name) => Number(name.slice(0, 4))));
}

describe('R1-87 adds no migration', () => {
  it('TC-R1-87-69 (repo) no migration file of the item, no new migration number', () => {
    for (const kind of ['central', 'drive'] as const) {
      const files = filesOf(kind);
      expect(files.length, kind).toBeGreaterThan(0);
      expect(
        files.filter((name) => /area|r1_87/i.test(name)),
        kind,
      ).toStrictEqual([]);
      expect(highestOf(files), kind).toBe(HIGHEST[kind]);
    }
  });
});
