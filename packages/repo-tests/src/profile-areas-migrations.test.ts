// R1-87 needs no migration (lead decision L7): the rules are JSON text in
// drive_config_version.content and prb_app already reads the master tables. The test does not pin
// the highest migration number: other items add migrations on main at the same time.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const MIGRATIONS = join(repoRoot, 'packages/db/migrations');

function filesOf(kind: 'central' | 'drive'): string[] {
  return readdirSync(join(MIGRATIONS, kind)).filter((name) => name.endsWith('.sql'));
}

describe('R1-87 adds no migration', () => {
  it('TC-R1-87-69 (repo) no migration file of the item', () => {
    for (const kind of ['central', 'drive'] as const) {
      const files = filesOf(kind);
      expect(files.length, kind).toBeGreaterThan(0);
      expect(
        files.filter((name) => /area|r1_87/i.test(name)),
        kind,
      ).toStrictEqual([]);
    }
  });
});
