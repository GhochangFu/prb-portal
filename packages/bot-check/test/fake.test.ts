// The fake adapter (owner decision 2026-12-08: "A fake adapter is for tests").
import { describe, expect, it } from 'vitest';
import { payloadOf, useBotWorld } from './support/world.js';

const world = useBotWorld();

describe('the fake adapter', () => {
  it('TC-R1-06-41 (a) the fake adapter has the same form, passes 1 time and can fail', async () => {
    const w = world();
    const fake = w.fake();
    const issued = fake.issue('otp_request');
    expect(issued.challenge).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    expect(issued.challenge.endsWith(`.${'A'.repeat(43)}`)).toBe(true);
    expect(issued.difficultyBits).toBe(8);
    expect(issued.expiresInSeconds).toBe(300);
    expect(Object.keys(payloadOf(issued.challenge))).toEqual(['v', 'id', 'action', 'exp', 'bits']);
    expect(payloadOf(issued.challenge)).toMatchObject({ v: 1, action: 'otp_request', bits: 8 });

    const solution = { challenge: issued.challenge, nonce: 'pass' };
    expect(await fake.verify('otp_request', solution)).toBe(true);
    expect(await fake.verify('otp_request', solution)).toBe(false);
    expect(await w.keys('bot:used:*')).toHaveLength(1);

    const next = fake.issue('otp_request').challenge;
    expect(await fake.verify('otp_request', { challenge: next, nonce: 'fail' })).toBe(false);
    // The action and the expiry are checked as for pow.
    expect(await fake.verify('registration', { challenge: next, nonce: 'pass' })).toBe(false);
    w.at(300);
    expect(await fake.verify('otp_request', { challenge: next, nonce: 'pass' })).toBe(false);
    expect(await w.keys('bot:used:*')).toHaveLength(1);
  });
});
