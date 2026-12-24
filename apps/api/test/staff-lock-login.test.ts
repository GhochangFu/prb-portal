// The login of an account with a staff lock (R1-116, rules 3, 4, 6 and 9): only the right password
// gives 403 account_staff_locked; a wrong password gives the answer and the work of each other
// account; a login at the same time as the lock gives no session that works; and the password from
// before a lock never works again.
import { TRUST_COOKIE } from '../src/common/login-trust/trust-cookie.js';
import type request from 'supertest';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  ACCOUNT,
  P1,
  P2,
  P3,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionCookiesOf,
  sessionKeys,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { recordWork } from './contact-request-work.js';
import {
  candidateKeys,
  expectEqualAnswers,
  expectWrong401,
  ipn,
  loginFrom,
  recordingHasher,
  runtimeOf,
} from './login-lock-world.js';
import { jar, lock as loginLock, loginOn, trustOf } from './login-trust-world.js';
import {
  LOCK_REASON,
  STAFF_LOCKED,
  completeReset,
  resetToken,
  rowOf,
  useStaffLocks,
} from './staff-lock-world.js';

const world = useAccountWorld();
const locks = useStaffLocks();

const A1 = '9876500001';
const REG_1 = 'WBPRB26R0000001';
const REG_2 = 'WBPRB26R0000002';
const NOBODY = 'WBPRB26R0000099';
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };

// 403 account_staff_locked with only the code and the request ID, and no cookie.
function expectStaffLocked(res: request.Response): void {
  expectError(res, 403, STAFF_LOCKED);
  expect(sessionCookiesOf(res)).toEqual([]);
  expect(trustOf(res)).toBeUndefined();
}

async function setUp(options: { a2?: boolean } = {}) {
  const w = world();
  w.configure(BOT_FREE);
  const a1 = await w.seedA1();
  const a2 = options.a2 === true ? await w.seedA2() : undefined;
  const calls = { hash: 0, verify: [] as string[] };
  const c = await w.c({ hasher: recordingHasher(calls) });
  return { w, a1, a2, c, calls };
}

describe('the login of an account with a staff lock', () => {
  it('TC-R1-116-24 the right password gives 403 account_staff_locked and nothing else', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedAccount({
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      mobile: A1,
      email: 'a1@example.test',
      password: P1,
      argon2: { memoryKib: 64, timeCost: 1, parallelism: 1 },
    });
    const c = await w.c();
    const before = await rowOf(w, a1.id);
    const device = jar({ [TRUST_COOKIE]: `${'a'.repeat(43)}.${'b'.repeat(43)}` });
    await locks.lock(w, a1.id);
    for (const login of [A1, REG_1]) {
      expectStaffLocked(await loginOn(c, device, login, P1, ipn(1)));
    }
    expect(await sessionKeys(w)).toEqual([]);
    expect((await w.keys('login:trust:*')).filter((key) => /:[0-9a-f]{64}$/.test(key))).toEqual([]);
    expect((await rowOf(w, a1.id)).password_hash).toBe(before.password_hash);
    expect(await w.auditEvents('account.password_rehash')).toEqual([]);
    const lines = eventsOf(c, 'login_staff_locked');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ accountId: a1.id });
    expectNoSecret(c.logs.text, [P1, LOCK_REASON, a1.name, A1, a1.email]);
  });

  it('TC-R1-116-25 a wrong password gives the same answer and the same work for a locked account, an account and no account', async () => {
    const { w, a1, c, calls } = await setUp({ a2: true });
    await locks.lock(w, a1.id);
    // The first use of each script on the connection sends its text.
    await loginFrom(c, 'WBPRB26R0000098', P3, ipn(1));
    const recorder = await recordWork(w, c);
    onTestFinished(() => {
      recorder.stop();
    });
    const made: { login: string; res: request.Response; work: unknown; hashes: number }[] = [];
    for (const [index, login] of [REG_1, REG_2, NOBODY].entries()) {
      const count = calls.verify.length;
      const { res, before } = await recorder.of(() => loginFrom(c, login, P3, ipn(10 + index)));
      expectWrong401(res);
      made.push({ login, res, work: before, hashes: calls.verify.length - count });
    }
    const [first] = made;
    if (first === undefined) throw new Error('no login');
    expect(first.hashes).toBe(1);
    for (const { login, res, work, hashes } of made) {
      expectEqualAnswers(res, first.res);
      expect(work, login).toEqual(first.work);
      expect(hashes, login).toBe(1);
    }
    expect(calls.hash).toBe(0);
  });

  it('TC-R1-116-26 the login delay of R1-46 and the staff lock are separate', async () => {
    const { w, a1, a2, c } = await setUp({ a2: true });
    await locks.lock(w, a1.id);
    // (a) A lock on the login text.
    await loginLock(c, w, A1);
    const res = await loginFrom(c, A1, P1, ipn(90));
    expectError(res, 429, 'too_many_requests');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    // (b) The other login text of the account: only the hidden subject has the lock.
    expectWrong401(await loginFrom(c, REG_1, P1, ipn(91)));
    // After the end of the login lock.
    w.at(86_400);
    expectStaffLocked(await loginFrom(c, A1, P1, ipn(92)));
    expect((await w.auditEvents('account.login_locked')).length).toBeGreaterThan(0);

    // A login lock is not a staff lock.
    await loginLock(c, w, '9876500002', { at: 90_000, password: P1, first: 100 });
    if (a2 === undefined) throw new Error('no A2');
    const { account } = candidateKeys(w, '9876500002', ipn(100));
    await expect(locks.unlock(w, a2.id)).rejects.toThrow('not_locked');
    expect(account).toMatch(/^login:lim:/);
    expectError(await loginFrom(c, '9876500002', P2, ipn(190)), 429, 'too_many_requests');
  });

  it.each([
    ['after the read of the account', 'verify', 'before'],
    ['after the password check', 'verify', 'after'],
    ['after the session', 'create', 'after'],
    ['after the trust', 'trust', 'after'],
  ] as const)(
    'TC-R1-116-27 a lock %s of a login at the same time: no session and no trust works',
    async (_name, step, when) => {
      const w = world();
      w.configure(BOT_FREE);
      const a1 = await w.seedA1();
      const c = await w.c();
      let done = false;
      const hook = async <T>(work: () => Promise<T>): Promise<T> => {
        const now = async (): Promise<void> => {
          if (done) return;
          done = true;
          await locks.lock(w, a1.id);
        };
        if (when === 'before') await now();
        const result = await work();
        if (when === 'after') await now();
        return result;
      };
      const { hasher, sessions, loginTrust } = runtimeOf(c);
      if (step === 'verify') {
        const verify = hasher.verify.bind(hasher);
        vi.spyOn(hasher, 'verify').mockImplementation((stored, text) =>
          hook(() => verify(stored, text)),
        );
      } else if (step === 'create') {
        const create = sessions.create.bind(sessions);
        vi.spyOn(sessions, 'create').mockImplementation((...args) => hook(() => create(...args)));
      } else {
        const create = loginTrust.create.bind(loginTrust);
        vi.spyOn(loginTrust, 'create').mockImplementation((input) => hook(() => create(input)));
      }
      const device = jar();
      const res = await loginOn(c, device, A1, P1, ipn(1));
      expect(done).toBe(true);
      const cookie = device.header();
      if (step === 'trust') {
        expect(res.status).toBe(200);
        expectError(await c.send('get', ACCOUNT, { cookie: cookie ?? '' }), 401, 'unauthorized');
      } else {
        expectStaffLocked(res);
        expect(await sessionKeys(w)).toEqual([]);
      }
      w.at(60);
      await locks.unlock(w, a1.id);
      if (cookie !== undefined) {
        expectError(await c.send('get', ACCOUNT, { cookie }), 401, 'unauthorized');
      }
      await loginLock(c, w, A1, { at: 61 });
      expectError(await loginOn(c, device, A1, P1, ipn(90)), 429, 'too_many_requests');
    },
  );
});

describe('the password from before a lock', () => {
  it('TC-R1-116-31 it gives the answer and the work of a wrong password after the unlock', async () => {
    const { w, a1, c, calls } = await setUp({ a2: true });
    const row = await rowOf(w, a1.id);
    await locks.cycle(w, a1.id);
    await loginFrom(c, 'WBPRB26R0000098', P3, ipn(1));
    const recorder = await recordWork(w, c);
    onTestFinished(() => {
      recorder.stop();
    });
    const count = calls.verify.length;
    const old = await recorder.of(() => loginFrom(c, REG_1, P1, ipn(10)));
    const wrong = await recorder.of(() => loginFrom(c, REG_2, P3, ipn(11)));
    expectWrong401(old.res);
    expectEqualAnswers(old.res, wrong.res);
    expect(old.before).toEqual(wrong.before);
    expect(calls.verify).toHaveLength(count + 2);
    expect(calls.hash).toBe(0);
    expect(setCookiesOf(old.res)).toHaveLength(setCookiesOf(wrong.res).length);
    expect(await sessionKeys(w)).toEqual([]);
    expect(await rowOf(w, a1.id)).toEqual(row);
    expect(eventsOf(c, 'login_succeeded')).toEqual([]);
  });

  it('TC-R1-116-33 each lock stops the password of its time, and no later lock makes an old one valid', async () => {
    const { w, a1, c } = await setUp();
    let n = 1;
    const refused = async (app: ApiApp, passwords: string[]): Promise<void> => {
      for (const password of passwords) {
        expectWrong401(await loginFrom(app, A1, password, ipn(n)));
        n += 1;
      }
    };
    await locks.cycle(w, a1.id);
    await refused(c, [P1]);
    w.at(60);
    await locks.cycle(w, a1.id);
    await refused(c, [P1]);
    w.at(120);
    const reset = await completeReset(c, A1, await token(w), P2);
    expect(reset.status, reset.text).toBe(204);
    expect((await loginFrom(c, A1, P2, ipn(80))).status).toBe(200);
    w.at(180);
    await locks.cycle(w, a1.id);
    await refused(c, [P1, P2]);
  });
});

const token = (w: AccountWorld): Promise<string> => resetToken(w, A1);
