// Review Focus 5 and the login limit (R1-46): the answer time of a refused login does not show the
// password or the account. A refused login verifies the dummy hash 1 time, as a wrong login of an
// account and a login with no account do. This file runs in the timing run of apps/api
// (vitest.timing.config.ts, 1 file at a time), with an app on a real port. The limit is loose (the
// medians only): the test guards against a refused path with no hash work (a fast 429). The limit
// is 20 ms, as the median limit of TC-R1-06-51, not the 50 ms of the test-case file: 1 verify with
// the settings of S1 takes about 30 ms on a fast computer, so a limit of 50 ms does not see a
// refused path with no verify.
import { parseLogin } from '@prb/accounts';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { decoySubject } from '../../src/account/session/login-attempts.store.js';
import { ORIGIN, P1, P2, P3, SESSION, useAccountWorld } from '../account-world.js';
import { IPA, IPB, runtimeOf } from '../login-lock-world.js';

const world = useAccountWorld();

const ROUNDS = 30;
const WARM_UP = 5;
const MEDIAN_LIMIT_MS = 20;
// The account counters of the paths (1) and (2) are cleared after each UNLOCK_EVERY rounds, so
// that they never get a delay (4 rounds are 4 tries from IPA for each). R1-72: the clear is of
// both layers (the login text and the account, or the decoy of a text with no account).
const UNLOCK_EVERY = 4;

type Path = '1' | '2' | '3a' | '3b' | '4';

// A copy of apps/otp/test/timing/timing.ts.
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle];
  const low = sorted[sorted.length % 2 === 0 ? middle - 1 : middle];
  if (high === undefined || low === undefined) throw new Error('no values');
  return (low + high) / 2;
}

// The paths of pathNames: 5 warm-up rounds, then ROUNDS rounds. Gives the median of each path.
async function run(
  pathNames: Path[],
  annotate: (message: string, type?: string) => Promise<unknown>,
): Promise<(path: Path) => number> {
  const w = world();
  // The fake clock stays at T0: the delay of A2 and IPB does not end.
  w.configure({ BOT_CHECK_IP_FREE: '10000', BOT_CHECK_DEVICE_FREE: '10000' });
  const a1 = await w.seedA1();
  const a2 = await w.seedA2();
  const c = await w.c();
  const { loginLimit } = runtimeOf(c);
  await c.app.listen(0, '127.0.0.1');
  const url = await c.app.getUrl();

  const login = async (text: string, password: string, ip: string) => {
    const start = performance.now();
    const res = await fetch(`${url}${SESSION}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, origin: ORIGIN },
      body: JSON.stringify({ login: text, password }),
    });
    await res.text();
    return { ms: performance.now() - start, status: res.status };
  };
  // P2 is the right password of A2, and P1 and P3 are wrong passwords of A2.
  const paths: Record<Path, () => ReturnType<typeof login>> = {
    '1': () => login('9876500001', P2, IPA),
    '2': () => login('9876500003', P2, IPA),
    '3a': () => login('9876500002', P1, IPB),
    '3b': () => login('9876500002', P2, IPB),
    // R1-72: the registration number of A2 at IPB: a refusal of the hidden layer (the delay of the
    // account of A2 and IPB), the 401 of a wrong password.
    '4': () => login(a2.registrationNo, P3, IPB),
  };
  const expected: Record<Path, number> = { '1': 401, '2': 401, '3a': 429, '3b': 429, '4': 401 };
  const unlock = async () => {
    await loginLimit.unlockAll(`account:${a1.id}`);
    await loginLimit.unlockAll('login:9876500001');
    await loginLimit.unlockAll('login:9876500003');
    await loginLimit.unlockAll(decoySubject(parseLogin('9876500003')));
    // Not the account subject of A2: its delay must stay.
    if (pathNames.includes('4')) await loginLimit.unlockAll(`login:${a2.registrationNo}`);
  };

  // The delay of the pair A2 and IPB.
  for (let i = 0; i < 5; i += 1) expect((await login('9876500002', P3, IPB)).status).toBe(401);
  for (let i = 0; i < WARM_UP; i += 1) {
    for (const path of pathNames) await paths[path]();
    await unlock();
  }

  const times = new Map<Path, number[]>(pathNames.map((path) => [path, []]));
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const path of pathNames) {
      const answer = await paths[path]();
      expect({ path, status: answer.status }).toEqual({ path, status: expected[path] });
      times.get(path)?.push(answer.ms);
    }
    if ((round + 1) % UNLOCK_EVERY === 0) await unlock();
  }

  const medianOf = (path: Path) => median(times.get(path) ?? []);
  const round = (ms: number) => Math.round(ms * 10) / 10;
  const report = Object.fromEntries(pathNames.map((path) => [path, round(medianOf(path))]));
  await annotate(JSON.stringify(report), 'timing');
  for (const path of pathNames) expect(times.get(path)).toHaveLength(ROUNDS);
  return medianOf;
}

describe('no password or account in the answer time of a refused login (timing)', () => {
  it('TC-R1-46-51 (timing) the answer time of a refused login does not show the password or the account', async ({
    annotate,
  }) => {
    const medianOf = await run(['1', '2', '3a', '3b'], annotate);
    for (const path of ['2', '3a', '3b'] as const) {
      expect(Math.abs(medianOf(path) - medianOf('1'))).toBeLessThan(MEDIAN_LIMIT_MS);
    }
  });

  it('TC-R1-72-51 (timing) the answer time of a hidden refusal does not show the account', async ({
    annotate,
  }) => {
    const medianOf = await run(['1', '2', '3a', '3b', '4'], annotate);
    for (const path of ['2', '3a', '3b', '4'] as const) {
      expect(Math.abs(medianOf(path) - medianOf('1'))).toBeLessThan(MEDIAN_LIMIT_MS);
    }
  });
});
