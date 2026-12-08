// The checks of a challenge before the one-time mark. They need no Redis: the Redis client of
// these tests throws on each call.
import { timingSafeEqual } from 'node:crypto';
import { testPassword } from '@prb/testing';
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { createPowAdapter, solveChallenge } from '../src/index.js';
import type { BotCheckAdapter } from '../src/index.js';
import { encodePayload, parts, payloadOf } from './support/world.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return { ...real, timingSafeEqual: vi.fn(real.timingSafeEqual) };
});

const T0 = Date.parse('2026-12-08T10:00:00.000Z');

// A Redis client that throws on each call.
const NO_REDIS = new Proxy(
  {},
  {
    get() {
      return () => {
        throw new Error('no Redis in a unit test');
      };
    },
  },
) as unknown as Redis;

function adapter(hmacKey: string): BotCheckAdapter {
  return createPowAdapter({
    redis: NO_REDIS,
    hmacKey,
    difficultyBits: 8,
    challengeTtlSeconds: 300,
    now: () => new Date(T0),
  });
}

// The challenge with the payload changed and the old signature.
function changed(challenge: string, changes: Record<string, unknown>): string {
  return `${encodePayload({ ...payloadOf(challenge), ...changes })}.${parts(challenge).signature}`;
}

describe('the checks of a challenge', () => {
  it('TC-R1-06-35 a changed challenge does not verify', async () => {
    const key = testPassword('bot-hmac');
    const pow = adapter(key);
    const x = pow.issue('registration').challenge;
    expect(payloadOf(x)).toMatchObject({ v: 1, action: 'registration', bits: 8 });
    const spy = vi.mocked(timingSafeEqual);

    // The unchanged challenge with a right nonce passes all checks and gets to Redis.
    await expect(
      pow.verify('registration', { challenge: x, nonce: solveChallenge(x) }),
    ).rejects.toThrow('no Redis in a unit test');

    const sig = parts(x).signature;
    const otherChar = sig.startsWith('B') ? 'C' : 'B';
    const cases: [string, string, 'registration' | 'otp_request'][] = [
      ['(a) bits 1', changed(x, { bits: 1 }), 'registration'],
      ['(b) exp + 3600', changed(x, { exp: Number(payloadOf(x).exp) + 3600 }), 'registration'],
      ['(c) action otp_request', changed(x, { action: 'otp_request' }), 'otp_request'],
      [
        '(d) 1 character changed',
        `${parts(x).payload}.${otherChar}${sig.slice(1)}`,
        'registration',
      ],
      [
        '(e) another key',
        adapter(testPassword('bot-other')).issue('registration').challenge,
        'registration',
      ],
      ['(f) no signature', parts(x).payload, 'registration'],
      ['(f) an empty signature', `${parts(x).payload}.`, 'registration'],
      ['(g) unchanged, another action', x, 'otp_request'],
    ];
    for (const [name, challenge, action] of cases) {
      spy.mockClear();
      // A right nonce for the changed challenge: only the change can refuse it. A challenge
      // without 2 parts gets the nonce of x.
      const nonce = solveChallenge(challenge.split('.').length === 2 ? challenge : x);
      await expect(pow.verify(action, { challenge, nonce }), name).resolves.toBe(false);
      if (name.startsWith('(d)') || name.startsWith('(e)')) {
        expect(spy.mock.calls.length, name).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
