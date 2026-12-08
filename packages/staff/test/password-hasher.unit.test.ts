// The staff password hasher: Argon2id of @prb/accounts with the settings of the admin group.
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { createStaffPasswordHasher } from '../src/index.js';

const S7 = { memoryKib: 19456, timeCost: 2, parallelism: 1 };
const LOW = { memoryKib: 8192, timeCost: 2, parallelism: 1 };
const HASH = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;

describe('the staff password hasher', () => {
  it('TC-R1-07-10 the staff hasher makes Argon2id hashes and does not trim', async () => {
    const Q8 = testPassword('staff');
    const Q9 = testPassword('staff');
    const hasher = await createStaffPasswordHasher(S7);

    const stored = await hasher.hash(Q8);
    expect(stored.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(stored).toMatch(HASH);
    expect(stored).not.toContain(Q8);
    expect(await hasher.verify(stored, Q8)).toBe(true);
    expect(await hasher.verify(stored, `${Q8} `)).toBe(false);
    expect(await hasher.verify(stored, Q9)).toBe(false);

    const low = await (await createStaffPasswordHasher(LOW)).hash(Q8);
    expect(low.startsWith('$argon2id$v=19$m=8192,t=2,p=1$')).toBe(true);
    expect(hasher.needsRehash(low)).toBe(true);
    expect(hasher.needsRehash(stored)).toBe(false);

    // The dummy hash is a full hash with the settings, and no known password matches it.
    expect(hasher.dummyHash).toMatch(HASH);
    expect(await hasher.verify(hasher.dummyHash, Q8)).toBe(false);
    expect(hasher.needsRehash(hasher.dummyHash)).toBe(false);
  });
});
