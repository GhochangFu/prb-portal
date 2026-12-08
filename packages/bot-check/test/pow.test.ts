// The pow adapter and the gate on a real Redis (owner decision 2026-12-08: an own challenge behind
// an adapter, a one-time mark in Redis).
import { describe, expect, it } from 'vitest';
import { createPowAdapter, solveChallenge } from '../src/index.js';
import {
  IPA,
  T0,
  payloadOf,
  rightNonces,
  useBotWorld,
  wrongNonce,
  zeroBits,
} from './support/world.js';

const world = useBotWorld();

describe('the pow adapter', () => {
  it('TC-R1-06-31 a right solution verifies and writes 1 mark', async () => {
    const w = world();
    const adapter = w.pow();
    const issued = adapter.issue('otp_request');
    const x = issued.challenge;
    expect(issued.difficultyBits).toBe(8);
    expect(issued.expiresInSeconds).toBe(300);
    expect(payloadOf(x).bits).toBe(8);
    const n = solveChallenge(x);
    expect(n).toMatch(/^[A-Za-z0-9]{1,32}$/);
    // issue writes nothing to Redis.
    expect(await w.keys('*')).toEqual([]);

    w.at(10);
    expect(await adapter.verify('otp_request', { challenge: x, nonce: n })).toBe(true);

    const marks = await w.keys('bot:used:*');
    expect(marks).toHaveLength(1);
    expect(await w.keys('*')).toEqual(marks);
    const mark = marks[0] ?? '';
    expect(mark).toMatch(/^bot:used:[0-9a-f]{64}$/);
    expect(mark).not.toContain(String(payloadOf(x).id));
    const ttl = await w.redis.ttl(mark);
    expect(ttl).toBeGreaterThanOrEqual(349);
    expect(ttl).toBeLessThanOrEqual(351);
  });

  it('TC-R1-06-32 a wrong or bad nonce does not verify and writes no mark', async () => {
    const w = world();
    const adapter = w.pow();
    const x = adapter.issue('otp_request').challenge;
    const m = wrongNonce(x);
    const bad: unknown[] = [
      { challenge: x, nonce: m }, // (a) a wrong hash
      { challenge: x, nonce: '' }, // (b)
      { challenge: x, nonce: 'a'.repeat(33) }, // (c)
      { challenge: x, nonce: '৫৫' }, // (d) Bengali digits
      { challenge: x }, // (e) no nonce key
    ];
    for (const solution of bad) {
      expect(await adapter.verify('otp_request', solution), JSON.stringify(solution)).toBe(false);
    }
    expect(await w.keys('bot:used:*')).toEqual([]);

    // The gate: above the free limit of the IP address, each bad solution gives 'failed', and no
    // solution gives 'required'.
    const gate = w.gate({ BOT_CHECK_IP_FREE: '1' });
    const first = await gate.check({
      action: 'otp_request',
      ip: IPA,
      deviceId: undefined,
      solution: undefined,
    });
    expect(first.allowed).toBe(true);
    for (const solution of bad) {
      const result = await gate.check({
        action: 'otp_request',
        ip: IPA,
        deviceId: undefined,
        solution,
      });
      expect(result, JSON.stringify(solution)).toMatchObject({ allowed: false, reason: 'failed' });
    }
    const none = await gate.check({
      action: 'otp_request',
      ip: IPA,
      deviceId: undefined,
      solution: undefined,
    });
    expect(none).toMatchObject({ allowed: false, reason: 'required' });
    expect(await w.keys('bot:used:*')).toEqual([]);
  });

  it('TC-R1-06-32 (bits) a difficulty that is not a multiple of 8 checks the bits of the last byte', async () => {
    const w = world();
    for (const bits of [9, 12]) {
      const adapter = createPowAdapter({
        redis: w.redis,
        hmacKey: w.hmacKey,
        difficultyBits: bits,
        challengeTtlSeconds: 300,
        now: w.now,
      });
      const x = adapter.issue('otp_request').challenge;
      expect(payloadOf(x).bits).toBe(bits);
      // A nonce with exactly bits - 1 zero bits (the full bytes are right, the last bit is not).
      let edge = '';
      for (let n = 0; edge === ''; n += 1) {
        if (zeroBits(x, `e${String(n)}`) === bits - 1) edge = `e${String(n)}`;
      }
      expect(await adapter.verify('otp_request', { challenge: x, nonce: edge }), 'edge').toBe(
        false,
      );
      expect(await adapter.verify('otp_request', { challenge: x, nonce: wrongNonce(x) })).toBe(
        false,
      );
      expect(await w.keys('bot:used:*')).toEqual([]);
      const [right = ''] = rightNonces(x, 1);
      expect(zeroBits(x, right)).toBeGreaterThanOrEqual(bits);
      expect(await adapter.verify('otp_request', { challenge: x, nonce: right }), 'right').toBe(
        true,
      );
      // solveChallenge finds a solution of the same difficulty.
      const y = adapter.issue('otp_request').challenge;
      expect(zeroBits(y, solveChallenge(y))).toBeGreaterThanOrEqual(bits);
      expect(await adapter.verify('otp_request', { challenge: y, nonce: solveChallenge(y) })).toBe(
        true,
      );
      await w.redis.flushall();
    }
  });

  it('TC-R1-06-33 a challenge is refused from its last second on', async () => {
    const w = world();
    const adapter = w.pow();
    const x1 = adapter.issue('otp_request').challenge;
    const x2 = adapter.issue('otp_request').challenge;
    expect(payloadOf(x1).exp).toBe(T0 / 1000 + 300);

    w.at(299);
    expect(await adapter.verify('otp_request', { challenge: x1, nonce: solveChallenge(x1) })).toBe(
      true,
    );
    expect(await w.keys('bot:used:*')).toHaveLength(1);

    w.at(300);
    expect(await adapter.verify('otp_request', { challenge: x2, nonce: solveChallenge(x2) })).toBe(
      false,
    );
    expect(await w.keys('bot:used:*')).toHaveLength(1);
  });

  it('TC-R1-06-34 a challenge verifies 1 time only', async () => {
    const w = world();
    const adapter = w.pow();
    const x = adapter.issue('registration').challenge;
    const [n = '', n2 = ''] = rightNonces(x, 2);
    expect(n).not.toBe(n2);

    // (a) The same solution 2 times.
    expect(await adapter.verify('registration', { challenge: x, nonce: n })).toBe(true);
    expect(await adapter.verify('registration', { challenge: x, nonce: n })).toBe(false);
    // (b) The mark is for the challenge, not for the nonce.
    expect(await adapter.verify('registration', { challenge: x, nonce: n2 })).toBe(false);

    // (c) 5 verifies at the same time.
    const y = adapter.issue('registration').challenge;
    const k = solveChallenge(y);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => adapter.verify('registration', { challenge: y, nonce: k })),
    );
    expect(results.filter((result) => result)).toHaveLength(1);
    expect(results.filter((result) => !result)).toHaveLength(4);
    expect(await w.keys('bot:used:*')).toHaveLength(2);
  });
});
