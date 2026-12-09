// R1-12: the checks of the migration 0008_candidate_profile use the values of @prb/profile
// (TC-R1-12-80, unit). The database refuses what the code of the profile cannot write.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AADHAAR_CIPHERTEXT_BYTES, AADHAAR_KEY_ID_PATTERN } from '@prb/profile';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const MIGRATION = 'packages/db/migrations/central/0008_candidate_profile.sql';

function migration(): string {
  return readFileSync(join(repoRoot, MIGRATION), 'utf8');
}

describe('the migration of the candidate profile', () => {
  it('TC-R1-12-80 (unit) the checks of the file use the values of @prb/profile', () => {
    const text = migration();

    const keyIds = [...text.matchAll(/aadhaar_key_id ~ '([^']+)'/g)];
    expect(keyIds).toHaveLength(1);
    expect(keyIds[0]?.[1]).toBe(AADHAAR_KEY_ID_PATTERN.source);
    expect(keyIds[0]?.[1]).toBe('^[a-z0-9]{1,16}$');

    const lengths = [...text.matchAll(/octet_length\(aadhaar_ciphertext\) = ([0-9]+)/g)];
    expect(lengths).toHaveLength(1);
    expect(Number(lengths[0]?.[1])).toBe(AADHAAR_CIPHERTEXT_BYTES);
    expect(Number(lengths[0]?.[1])).toBe(40);

    expect(text).toContain('(aadhaar_ciphertext is null) = (aadhaar_key_id is null)');
  });
});
