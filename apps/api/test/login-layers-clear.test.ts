// The 2 layers of the candidate login limit (R1-72) with the trusted devices of R1-70, the clear of
// a right password, the password change, the refused requests, a new account of a text, the R1-46
// keys of a running system, and the boundaries of the hidden layer.
import { createTelemetryMemory, startTelemetry, type Telemetry } from '@prb/telemetry';
import { describe, expect, it, vi } from 'vitest';
import { createLoginLimit } from '../src/common/login-limit/login-limit.store.js';
import { PASSWORD, registrationFlow, sendOf, type FlowContext } from './account-flows.js';
import {
  P1,
  P2,
  P3,
  SESSION,
  TELEMETRY_OFF,
  eventsOf,
  expectError,
  sessionTokenOf,
  useAccountWorld,
  type AccountWorld,
} from './account-world.js';
import {
  IPA,
  IPB,
  IPC,
  candidateKeys,
  delay,
  expectRefused,
  expectWrong401,
  ipn,
  loginFrom,
  noSessionCheck,
  recordingHasher,
  runtimeOf,
  wrongLogin,
} from './login-lock-world.js';
import { jar, lock, loginOn, trustOf } from './login-trust-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const M1 = '9876500001';
const R1 = 'WBPRB26R0000001';
const T0 = Date.parse('2026-12-08T10:00:00.000Z');
// P2 is a wrong password of A1 and the right password of A2. P3 is a wrong password of A2.

async function setUp(options: { telemetry?: Telemetry; config?: Record<string, string> } = {}) {
  const w = world();
  w.configure({ ...BOT_FREE, ...options.config });
  const a1 = await w.seedA1();
  const calls = { hash: 0, verify: [] as string[] };
  const c = await w.c({
    hasher: recordingHasher(calls),
    ...(options.telemetry === undefined ? {} : { telemetry: options.telemetry }),
  });
  return { w, a1, c, calls };
}

// The stored hash of the account.
async function storedHash(w: AccountWorld, id: string): Promise<string | undefined> {
  return w.central(async (client) => {
    const result = await client.query<{ password_hash: string }>(
      'select password_hash from public.candidate_account where id = $1',
      [id],
    );
    return result.rows[0]?.password_hash;
  });
}

// The blocks of the Redis dump of the login limit.
async function limitDump(w: AccountWorld): Promise<string> {
  return (await w.dump())
    .split(/\n(?! )/)
    .filter((block) => block.startsWith('login:lim:'))
    .join('\n');
}

describe('the 2 layers of the candidate login: trust and clear', () => {
  it('TC-R1-72-30 a trusted device logs in with the other text during an account lock', async () => {
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-candidate',
      exporter: 'memory',
      memory,
    });
    try {
      const { w, a1, c } = await setUp({ telemetry });
      const d1 = jar();
      const d2 = jar();
      w.at(-600);
      const signIn = await loginOn(c, d1, M1, P1, IPA);
      expect(signIn.status).toBe(200);
      const ta1 = trustOf(signIn);
      if (ta1 === undefined) throw new Error('no trust');
      await lock(c, w, M1);
      w.at(1);
      const noSession = await noSessionCheck(c, w);
      const refused = await loginOn(c, d2, R1, P1, IPB);
      expectWrong401(refused);
      await noSession(refused);
      const trusted = await loginOn(c, d1, R1, P1, IPA);
      expect(trusted.status).toBe(200);
      sessionTokenOf(trusted);
      const next = trustOf(trusted);
      expect(next).toBeDefined();
      expect(next).not.toBe(ta1);
      w.at(2);
      expect((await loginOn(c, d2, R1, P1, IPB)).status).toBe(200);
      w.at(3);
      expectRefused(await loginFrom(c, M1, P1, IPC), 57);
      w.at(4);
      expect((await loginOn(c, d1, M1, P1, IPA)).status).toBe(200);

      const lines = eventsOf(c, 'login_lock_trusted');
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(line.accountId).toBe(a1.id);
        expect(typeof line.requestId).toBe('string');
        expect(line).not.toHaveProperty('ip');
      }
      for (const value of [ta1, next ?? '']) expect(c.logs.text).not.toContain(value);
      const points = (await memory.points())
        .filter(
          (point) => point.service === 'prb-api-candidate' && point.metric === 'prb.login.trusted',
        )
        .map(({ attributes, sum }) => ({ attributes, sum }));
      expect(points).toEqual([{ attributes: { group: 'candidate' }, sum: 2 }]);
    } finally {
      await telemetry.shutdown();
    }
  });

  it('TC-R1-72-31 a trust does not pass the hidden pair delay, and a hidden refusal does not count a trusted try', async () => {
    const { w, c } = await setUp();
    const d1 = jar();
    w.at(-600);
    expect((await loginOn(c, d1, M1, P1, IPA)).status).toBe(200);
    expect(d1.trust()).toBeDefined();
    await delay(c, w, M1, IPA);
    const fail = vi.spyOn(runtimeOf(c).loginTrust, 'fail');
    try {
      w.at(1);
      const noSession = await noSessionCheck(c, w);
      for (const password of [P1, P2]) {
        const res = await loginOn(c, d1, R1, password, IPA);
        expectWrong401(res);
        await noSession(res);
        expect(trustOf(res)).toBeUndefined();
      }
      expect(fail).not.toHaveBeenCalled();
    } finally {
      fail.mockRestore();
    }
    w.at(2);
    const res = await loginOn(c, d1, R1, P1, IPB);
    expect(res.status).toBe(200);
    expect(trustOf(res)).toBeDefined();
  });

  it('TC-R1-72-32 a right password clears both layers of its text, and not the other text', async () => {
    const { w, a1, c } = await setUp();
    const hidden = candidateKeys(w, `account:${a1.id}`, IPA);
    const expectHiddenClear = async () => {
      expect(await w.redis.exists(hidden.pair)).toBe(0);
      expect(await w.redis.hget(hidden.account, 'count')).toBeNull();
    };
    for (let i = 0; i < 2; i += 1) await wrongLogin(c, M1);
    for (let i = 0; i < 2; i += 1) await wrongLogin(c, R1);
    w.at(1);
    expect((await loginFrom(c, M1, P1, IPA)).status).toBe(200);
    await expectHiddenClear();
    w.at(2);
    for (let i = 0; i < 4; i += 1) expectWrong401(await wrongLogin(c, M1));
    expect((await loginFrom(c, M1, P1, IPA)).status).toBe(200);
    await expectHiddenClear();
    w.at(3);
    for (let i = 0; i < 3; i += 1) expectWrong401(await wrongLogin(c, R1));
    expectRefused(await loginFrom(c, R1, P1, IPA), 60);
  });

  it('TC-R1-72-34 the password change counts on the account subject only', async () => {
    const { w, a1, c } = await setUp();
    const k1 = await w.login(c, M1, P1, IPA);
    w.at(0);
    for (let i = 0; i < 4; i += 1) {
      const res = await c.send('put', PASSWORD, {
        body: { currentPassword: P2, newPassword: P3 },
        cookie: k1,
        ip: IPA,
      });
      expectError(res, 422, 'current_password_wrong');
    }
    expectWrong401(await wrongLogin(c, R1, IPA));
    const noSession = await noSessionCheck(c, w);
    for (const text of [R1, M1]) {
      const res = await loginFrom(c, text, P1, IPA);
      expectWrong401(res);
      await noSession(res);
    }
    const hash = await storedHash(w, a1.id);
    const change = await c.send('put', PASSWORD, {
      body: { currentPassword: P1, newPassword: P3 },
      cookie: k1,
      ip: IPA,
    });
    expectRefused(change, 60);
    expect(await storedHash(w, a1.id)).toBe(hash);
    expect((await loginFrom(c, M1, P1, IPB)).status).toBe(200);
  });

  it('TC-R1-72-35 a refused request takes no try on a layer', async () => {
    const { w, c, calls } = await setUp();
    const unchanged = async (send: () => Promise<void>) => {
      const before = await limitDump(w);
      const verifies = calls.verify.length;
      await send();
      expect(await limitDump(w)).toBe(before);
      expect(calls.verify).toHaveLength(verifies);
    };
    // (a)
    await unchanged(async () => {
      const res = await c.send('put', PASSWORD, {
        body: { currentPassword: P2, newPassword: P3 },
        ip: IPA,
      });
      expectError(res, 401, 'unauthorized');
    });
    // (b)
    await unchanged(async () => {
      const res = await c.send('post', SESSION, {
        body: { login: R1, password: P1 },
        ip: IPA,
        origin: 'https://evil.example',
      });
      expectError(res, 403, 'forbidden');
    });
    // (c)
    await unchanged(async () => {
      expectError(
        await c.send('post', SESSION, { body: { login: R1 }, ip: IPA }),
        400,
        'bad_request',
      );
    });
  });

  it('TC-R1-72-35 (d) a login that the bot check refuses takes no try', async () => {
    const { w, c, calls } = await setUp({
      config: { BOT_CHECK_IP_FREE: '1', BOT_CHECK_DEVICE_FREE: '1000' },
    });
    await c.send('post', SESSION, { body: { login: '9876500003', password: P2 }, ip: IPA });
    const before = await limitDump(w);
    const verifies = calls.verify.length;
    expectError(await loginFrom(c, R1, P1, IPA), 428, 'bot_check_required');
    expect(await limitDump(w)).toBe(before);
    expect(calls.verify).toHaveLength(verifies);
  });

  it('TC-R1-72-36 the visible subject of a text stays when an account gets the text', async () => {
    const w = world();
    w.configure(BOT_FREE);
    await w.startW();
    const o = await w.o();
    const c = await w.c();
    await delay(c, w, '9876500003', IPA);
    let clock = 10;
    w.at(clock);
    const ctx: FlowContext = {
      w,
      c: (method, path, options) => c.send(method, path, { ip: IPC, ...options }),
      o: sendOf(o),
      pause: (seconds) => {
        clock += seconds;
        w.at(clock);
        return Promise.resolve();
      },
    };
    // The registration flow gives the new account A3 the password P1 (P5 of the test-case file).
    await registrationFlow(ctx);
    w.at(11);
    expectRefused(await loginFrom(c, '9876500003', P1, IPA), 49);
    expect((await loginFrom(c, '9876500003', P1, IPB)).status).toBe(200);
  });

  it('TC-R1-72-37 the R1-46 keys of a running system are the hidden layer and the visible layer of an unknown text', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const old = createLoginLimit({
      redis: w.redis,
      hmacKey: w.env.SESSION_HMAC_KEY ?? '',
      prefix: 'login:lim:',
      maxFailures: 5,
      delayBaseSeconds: 60,
      lockSeconds: 900,
      accountMaxFailures: 20,
      accountLockSeconds: 60,
      windowSeconds: 900,
      now: () => new Date(T0),
    });
    for (let i = 0; i < 5; i += 1) await old.take(`account:${a1.id}`, IPA);
    for (let i = 0; i < 5; i += 1) await old.take('login:9876500003', IPA);
    const c = await w.c();
    w.at(1);
    const noSession = await noSessionCheck(c, w);
    for (const text of [M1, R1]) {
      const res = await loginFrom(c, text, P1, IPA);
      expectWrong401(res);
      await noSession(res);
    }
    expectRefused(await loginFrom(c, '9876500003', P2, IPA), 59);
    expect((await loginFrom(c, M1, P1, IPB)).status).toBe(200);
    w.at(60);
    expect((await loginFrom(c, M1, P1, IPA)).status).toBe(200);
  });

  it('TC-R1-72-38 (a) the hidden window is 900 s from the last try', async () => {
    const { w, c } = await setUp();
    for (let i = 0; i < 4; i += 1) expectWrong401(await wrongLogin(c, M1, IPA));
    w.at(899);
    expectWrong401(await wrongLogin(c, R1, IPA));
    w.at(900);
    const noSession = await noSessionCheck(c, w);
    const res = await loginFrom(c, R1, P1, IPA);
    expectWrong401(res);
    await noSession(res);
  });

  it('TC-R1-72-38 (b) a try 900 s after the last try is try 1 of a new hidden window', async () => {
    const { w, c } = await setUp();
    for (let i = 0; i < 4; i += 1) expectWrong401(await wrongLogin(c, M1, IPA));
    w.at(900);
    expectWrong401(await wrongLogin(c, R1, IPA));
    w.at(901);
    expect((await loginFrom(c, R1, P1, IPA)).status).toBe(200);
  });

  it('TC-R1-72-38 (c) the 20th try of the 2 texts locks the hidden layer for 60 s', async () => {
    const { w, c } = await setUp();
    for (let n = 1; n <= 19; n += 1) expectWrong401(await wrongLogin(c, M1, ipn(n)));
    expectWrong401(await wrongLogin(c, R1, ipn(20)));
    w.at(1);
    const noSession = await noSessionCheck(c, w);
    const res = await loginFrom(c, M1, P1, ipn(21));
    expectWrong401(res);
    await noSession(res);
    w.at(60);
    expect((await loginFrom(c, R1, P1, ipn(22))).status).toBe(200);
  });

  it('TC-R1-72-38 (d) the 19th try of the 2 texts does not lock the hidden layer', async () => {
    const { w, c } = await setUp();
    for (let n = 1; n <= 18; n += 1) expectWrong401(await wrongLogin(c, M1, ipn(n)));
    expectWrong401(await wrongLogin(c, R1, ipn(19)));
    w.at(1);
    expect((await loginFrom(c, M1, P1, ipn(20))).status).toBe(200);
  });
});
