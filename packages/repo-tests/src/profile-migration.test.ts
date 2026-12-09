// R1-12: the checks of the migration 0008_candidate_profile use the values of @prb/profile
// (TC-R1-12-80, unit). The database refuses what the code of the profile cannot write.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AADHAAR_CIPHERTEXT_BYTES,
  AADHAAR_KEY_ID_PATTERN,
  MASTER_CODE_PATTERN,
  STATE_CODE_PATTERN,
  WEST_BENGAL_STATE_CODE,
} from '@prb/profile';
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

  it('TC-R1-12-104 (migration) the code checks of the file use the 2 patterns', () => {
    const checks = [
      ...migration().matchAll(/constraint (\w+)_code_check check \(code ~ '([^']+)'\)/g),
    ];
    expect(checks.map((match) => match[1])).toStrictEqual([
      'state',
      'commissionerate',
      'district',
      'subdivision',
      'police_station',
    ]);
    for (const match of checks) {
      const expected =
        match[1] === 'state' ? STATE_CODE_PATTERN.source : MASTER_CODE_PATTERN.source;
      expect(match[2], match[1]).toBe(expected);
    }
  });

  it('TC-R1-12-85 (unit) the state checks of the file use WEST_BENGAL_STATE_CODE', () => {
    const text = migration();
    const states = [...text.matchAll(/(?:perm|comm)_state_code (?:is distinct from|=) '([^']+)'/g)];
    expect(states).toHaveLength(4);
    for (const match of states) {
      expect(match[1]).toBe(WEST_BENGAL_STATE_CODE);
      expect(match[1]).toBe('IN-WB');
    }
    expect(text).not.toContain("'WB'");
  });
});
