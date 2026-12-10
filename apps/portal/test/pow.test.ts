// The proof-of-work solver of the browser (planner decision P5). It must give the same nonce as
// solveChallenge of @prb/bot-check, and the pow adapter must accept it.
import { createHash, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { createPowAdapter, solveChallenge } from '@prb/bot-check';
import { challengeBits, hasLeadingZeroBits, sha256, solvePow } from '../lib/pow.js';

// The reference: hasZeroBits of packages/bot-check/src/pow.ts.
function hasZeroBits(hash: Buffer, bits: number): boolean {
  const fullBytes = Math.floor(bits / 8);
  for (let i = 0; i < fullBytes; i += 1) {
    if (hash[i] !== 0) return false;
  }
  const rest = bits % 8;
  return rest === 0 || (hash[fullBytes] ?? 0xff) >> (8 - rest) === 0;
}

function adapterOf(difficultyBits: number) {
  return createPowAdapter({
    redis: { set: () => Promise.resolve('OK') } as unknown as Redis,
    hmacKey: 'k'.repeat(32),
    difficultyBits,
    challengeTtlSeconds: 300,
  });
}

describe('the SHA-256 of the solver', () => {
  it('R1-44 pow: sha256 is the SHA-256 of node:crypto', () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 300]) {
      const bytes = new Uint8Array(randomBytes(length));
      expect(Buffer.from(sha256(bytes)).toString('hex'), String(length)).toBe(
        createHash('sha256').update(bytes).digest('hex'),
      );
    }
  });
});

describe('the solver of the bot check', () => {
  it('TC-R1-44-35 (solver) solvePow gives the nonce of solveChallenge and the adapter accepts it', async () => {
    const adapter = adapterOf(8);
    for (let i = 0; i < 20; i += 1) {
      const { challenge } = adapter.issue('login');
      expect(challengeBits(challenge)).toBe(8);
      const nonce = await solvePow(challenge);
      expect(nonce).toBe(solveChallenge(challenge));
      expect(await adapter.verify('login', { challenge, nonce })).toBe(true);
    }

    // A harder challenge too. No wall-clock limit here: the CI runner is shared and slow under
    // coverage, so a time bound only makes the test flaky. The e2e tests TC-R1-44-35 and -52 solve
    // the challenge in a real browser.
    const { challenge } = adapterOf(12).issue('registration');
    const nonce = await solvePow(challenge);
    expect(nonce).toBe(solveChallenge(challenge));
  }, 30_000);

  it('R1-44 pow: a bad challenge, an abort and the time limit give null', async () => {
    expect(await solvePow('x')).toBeNull();
    expect(challengeBits('x')).toBeNull();
    expect(challengeBits('!!!.sig')).toBeNull();
    const badBits = Buffer.from(JSON.stringify({ bits: 33 })).toString('base64url');
    expect(challengeBits(`${badBits}.sig`)).toBeNull();

    const { challenge } = adapterOf(8).issue('login');
    const controller = new AbortController();
    controller.abort();
    expect(await solvePow(challenge, { signal: controller.signal })).toBeNull();
    expect(await solvePow(challenge, { limitMs: 0 })).toBeNull();

    for (let i = 0; i < 1_000; i += 1) {
      const hash = randomBytes(32);
      // Some hashes start with zero bytes, so that the long bit counts are also tested.
      if (i % 4 === 0) hash.fill(0, 0, (i / 4) % 4);
      for (const bits of [1, 7, 8, 9, 18]) {
        expect(hasLeadingZeroBits(new Uint8Array(hash), bits)).toBe(hasZeroBits(hash, bits));
      }
    }
  });

  it('R1-44 pow: the loop pauses after each time slice', async () => {
    const { challenge } = adapterOf(12).issue('otp_request');
    let clock = 0;
    let pauses = 0;
    const nonce = await solvePow(challenge, {
      sliceMs: 1,
      limitMs: Number.MAX_SAFE_INTEGER,
      now: () => (clock += 1),
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
    });
    expect(nonce).toBe(solveChallenge(challenge));
    expect(pauses).toBeGreaterThan(0);
  });
});
