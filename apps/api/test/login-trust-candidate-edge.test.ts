// The edges of the trusted devices of the candidate login (R1-70): 2 logins with 1 trust cookie at
// the same time, the trust cookie is not a session, an error of the trust store, and a staff trust
// value in the candidate cookie.
import { testPassword } from '@prb/testing';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { cookieText } from '@prb/http';
import { makeTrustValue, TRUST_COOKIE } from '../src/common/login-trust/trust-cookie.js';
import { PASSWORD } from './account-flows.js';
import {
  ACCOUNT,
  P1,
  P3,
  SESSION,
  SESSION_COOKIE,
  eventsOf,
  expectError,
  sessionCookiesOf,
  sessionTokenOf,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import type { PasswordHasher } from '../src/account/account.runtime.js';
import { IPA, expectRefused, recordingHasher, runtimeOf } from './login-lock-world.js';
import {
  jar,
  lock,
  loginOn,
  redisCommands,
  sendOn,
  trustOf,
  type Jar,
} from './login-trust-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const A1_LOGIN = '9876500001';

async function setUp(wrap?: (inner: PasswordHasher) => PasswordHasher) {
  const w = world();
  w.configure(BOT_FREE);
  const a1 = await w.seedA1();
  const calls = { hash: 0, verify: [] as string[] };
  const record = recordingHasher(calls);
  const c = await w.c({ hasher: wrap ? (inner) => wrap(record(inner)) : record });
  return { w, a1, c, calls };
}

// A gate after the password verify: when it is armed, each verify waits until `size` verify calls
// have ended. So each of `size` logins at the same time reads the trust before any of them writes
// a new trust (decision P12 of the plan: the race of TC-R1-70-34 is deterministic).
function verifyGate(size: number) {
  let waiting: (() => void)[] = [];
  let armed = false;
  return {
    arm() {
      armed = true;
    },
    wrap: (inner: PasswordHasher): PasswordHasher => ({
      ...inner,
      async verify(stored, password) {
        const ok = await inner.verify(stored, password);
        if (armed) {
          await new Promise<void>((resolve) => {
            waiting.push(resolve);
            if (waiting.length === size) {
              armed = false;
              for (const go of waiting) go();
              waiting = [];
            }
          });
        }
        return ok;
      },
    }),
  };
}

// A normal sign-in on the device at w.at(at). Gives the trust value.
async function signIn(c: ApiApp, w: AccountWorld, device: Jar, at = -3600): Promise<string> {
  w.at(at);
  const res = await loginOn(c, device, A1_LOGIN, P1, IPA);
  expect(res.status).toBe(200);
  const value = trustOf(res);
  if (value === undefined) throw new Error('no trust cookie');
  return value;
}

describe('the edges of the trusted devices of the candidate login', () => {
  // 20 runs of 2 locks of 20 hashes each: about 45 s alone, more on a busy runner. The limit is
  // that of the other concurrency tests (submit-concurrency.test.ts).
  it(
    'TC-R1-70-34 2 logins with 1 trust cookie at the same time',
    { timeout: 300_000 },
    async () => {
      const gate = verifyGate(2);
      const { w, c } = await setUp(gate.wrap);
      for (let run = 0; run < 20; run += 1) {
        const base = run * 5000;
        const ta1 = await signIn(c, w, jar(), base);
        await lock(c, w, A1_LOGIN, { at: base + 100 });
        w.at(base + 101);
        gate.arm();
        const answers = await Promise.all(
          [1, 2].map(() => loginOn(c, jar({ [TRUST_COOKIE]: ta1 }), A1_LOGIN, P1, IPA)),
        );
        for (const res of answers) expect(res.status, `run ${String(run)}`).toBe(200);
        const sessions = answers.map((res) => sessionTokenOf(res));
        expect(new Set(sessions).size).toBe(2);
        const values = answers.map((res) => trustOf(res));
        for (const value of values) expect(value).toBeDefined();
        expect(new Set(values).size).toBe(2);

        await lock(c, w, A1_LOGIN, { first: 41, at: base + 102 });
        w.at(base + 103);
        expectRefused(await loginOn(c, jar({ [TRUST_COOKIE]: ta1 }), A1_LOGIN, P1, IPA), 59);
        for (const value of values) {
          const res = await loginOn(c, jar({ [TRUST_COOKIE]: value ?? '' }), A1_LOGIN, P1, IPA);
          expect(res.status).toBe(200);
        }
      }
    },
  );

  it('TC-R1-70-36 the trust cookie is not a session, and the log out ends it', async () => {
    const { w, c } = await setUp();
    const ta1 = await signIn(c, w, jar());
    const d1 = jar({ [TRUST_COOKIE]: ta1 });
    w.at(0);
    // A trust cookie with no session: 401 on each route that needs a login.
    expectError(await sendOn(c, d1, 'get', SESSION), 401, 'unauthorized');
    expectError(await sendOn(c, d1, 'get', ACCOUNT), 401, 'unauthorized');
    expectError(
      await sendOn(c, d1, 'put', PASSWORD, { body: { currentPassword: P1, newPassword: P3 } }),
      401,
      'unauthorized',
    );

    // The log out clears the session cookie and the trust cookie, and ends the trust of the device
    // (owner decision Q4 = b): after it, the device does not pass a lock.
    expect((await loginOn(c, d1, A1_LOGIN, P1, IPA)).status).toBe(200);
    const out = await sendOn(c, d1, 'delete', SESSION);
    expect(out.status).toBe(204);
    expect(setCookiesOf(out)).toEqual([
      cookieText(SESSION_COOKIE, '', { maxAgeSeconds: 0 }),
      cookieText(TRUST_COOKIE, '', { maxAgeSeconds: 0 }),
    ]);
    expect(d1.trust()).toBeUndefined();
    await lock(c, w, A1_LOGIN, { at: 10 });
    w.at(11);
    expectRefused(await loginOn(c, d1, A1_LOGIN, P1, IPA), 59);

    // A login from another origin: 403, no trust command and no cookie.
    const spy = redisCommands(c);
    let evil: request.Response;
    try {
      evil = await sendOn(c, d1, 'post', SESSION, {
        body: { login: A1_LOGIN, password: P1 },
        ip: IPA,
        origin: 'https://evil.example',
      });
    } finally {
      spy.restore();
    }
    expect(evil.status).toBe(403);
    expect(spy.trustCount()).toBe(0);
    expect(setCookiesOf(evil)).toEqual([]);
  });

  it('TC-R1-70-38 (a) a stopped Redis gives 500 and no cookie', async () => {
    const { w, c, calls } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1);
    w.at(0);
    calls.verify.length = 0;
    await w.ra.stopServer();
    try {
      const res = await loginOn(c, d1, A1_LOGIN, P1, IPA);
      expectError(res, 500, 'internal_error');
      expect(sessionCookiesOf(res)).toEqual([]);
      expect(trustOf(res)).toBeUndefined();
      expect(calls.verify).toEqual([]);
    } finally {
      await w.ra.startServer();
    }
  });

  it('TC-R1-70-38 (b) an error of the trust write gives the login with no trust cookie', async () => {
    const { w, a1, c } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1);
    w.at(0);
    vi.spyOn(runtimeOf(c).loginTrust, 'create').mockRejectedValueOnce(
      Object.assign(new Error('boom'), { code: 'ETEST' }),
    );
    const res = await loginOn(c, d1, A1_LOGIN, P1, IPA);
    expect(res.status).toBe(200);
    sessionTokenOf(res);
    expect(trustOf(res)).toBeUndefined();
    const lines = eventsOf(c, 'login_trust_error');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ errorName: 'Error', errorCode: 'ETEST', accountId: a1.id });
    expect(lines[0]).not.toHaveProperty('message');
    expect(lines[0]).not.toHaveProperty('stack');
    // The old trust is still valid.
    await lock(c, w, A1_LOGIN, { at: 10 });
    w.at(11);
    expect((await loginOn(c, d1, A1_LOGIN, P1, IPA)).status).toBe(200);
  });

  it('TC-R1-70-38 (c) an error of the trust check never opens a lock', async () => {
    const { w, c } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1);
    await lock(c, w, A1_LOGIN);
    w.at(1);
    vi.spyOn(runtimeOf(c).loginTrust, 'check').mockRejectedValueOnce(new Error('boom'));
    const res = await loginOn(c, d1, A1_LOGIN, P1, IPA);
    expectError(res, 500, 'internal_error');
    expect(sessionCookiesOf(res)).toEqual([]);
    expect(res.text).not.toContain('boom');
  });

  it('TC-R1-70-43 (f) a staff trust value is not a candidate trust', async () => {
    const { w, c } = await setUp();
    await lock(c, w, A1_LOGIN);
    const counts = await w.auditCounts();
    w.at(10);
    const staffValue = makeTrustValue(testPassword('staff-session-key')).value;
    const res = await c.send('post', SESSION, {
      body: { login: A1_LOGIN, password: P1 },
      ip: IPA,
      cookie: `${TRUST_COOKIE}=${staffValue}`,
    });
    expectRefused(res, 50);
    expect(await w.auditCounts()).toEqual(counts);
  });
});
