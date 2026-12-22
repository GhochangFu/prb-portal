// Review Focus 5 of R1-06: the answer time of a wrong login does not show whether an account
// exists. A login with no account verifies the dummy hash, and it counts the same way as a login
// of an account. This file runs in the timing run of apps/api (vitest.timing.config.ts, 1 file at a
// time), with an app on a real port.
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { IPA, ORIGIN, P2, SESSION, countingHasher, useAccountWorld } from '../account-world.js';

const world = useAccountWorld();

const GROUP = 50;
const WARM_UP = 10;
const MEDIAN_LIMIT_MS = 20;
const P95_LIMIT_MS = 50;

const KNOWN = '9876500001'; // A1
const UNKNOWN = '9876500003'; // no account

// The value at the rank ceil(p / 100 * n) of the sorted values (nearest rank). A copy of
// apps/otp/test/timing/timing.ts.
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const value = sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
  if (value === undefined) throw new Error('no values');
  return value;
}

// A copy of apps/otp/test/timing/timing.ts.
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle];
  const low = sorted[sorted.length % 2 === 0 ? middle - 1 : middle];
  if (high === undefined || low === undefined) throw new Error('no values');
  return (low + high) / 2;
}

describe('no account enumeration of the login (timing)', () => {
  it('TC-R1-06-51 (timing) (regression guard) the answer time does not show an account', async ({
    annotate,
  }) => {
    const w = world();
    await w.seedA1();
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });
    await c.app.listen(0, '127.0.0.1');
    const url = await c.app.getUrl();

    // 1 wrong login: its answer time, its count of verify calls, and the count of login counters
    // that the test deletes after it (each wrong login makes 4 counters: 1 account key and 1 pair key
    // for each of the 2 layers of R1-72).
    const wrongLogin = async (login: string) => {
      const verifies = calls.verify;
      const start = performance.now();
      const res = await fetch(`${url}${SESSION}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': IPA,
          origin: ORIGIN,
        },
        body: JSON.stringify({ login, password: P2 }),
      });
      await res.text();
      const ms = performance.now() - start;
      expect(res.status).toBe(401);
      const keys = await w.keys('login:lim:*');
      if (keys.length > 0) await w.redis.del(...keys);
      return { ms, verifies: calls.verify - verifies, counters: keys.length };
    };

    for (let i = 0; i < WARM_UP; i += 1) await wrongLogin(i % 2 === 0 ? KNOWN : UNKNOWN);

    const times = new Map<string, number[]>([
      [KNOWN, []],
      [UNKNOWN, []],
    ]);
    for (let i = 0; i < 2 * GROUP; i += 1) {
      const login = i % 2 === 0 ? KNOWN : UNKNOWN;
      const answer = await wrongLogin(login);
      expect({ login, verifies: answer.verifies, counters: answer.counters }).toEqual({
        login,
        verifies: 1,
        counters: 4,
      });
      times.get(login)?.push(answer.ms);
    }

    const known = times.get(KNOWN) ?? [];
    const unknown = times.get(UNKNOWN) ?? [];
    const round = (ms: number) => Math.round(ms * 10) / 10;
    const report = {
      known: { median: round(median(known)), p95: round(percentile(known, 95)) },
      unknown: { median: round(median(unknown)), p95: round(percentile(unknown, 95)) },
    };
    await annotate(JSON.stringify(report), 'timing');

    expect(known).toHaveLength(GROUP);
    expect(unknown).toHaveLength(GROUP);
    expect(Math.abs(median(known) - median(unknown))).toBeLessThan(MEDIAN_LIMIT_MS);
    expect(Math.abs(percentile(known, 95) - percentile(unknown, 95))).toBeLessThan(P95_LIMIT_MS);
  });
});
