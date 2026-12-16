// The log out of a candidate ends the trust of that device (R1-70, owner decision Q4 = b): the
// route reads the trust cookie of the request (as the login does), deletes its record and its index
// entry only when the trust is of the account of the session, and always clears the trust cookie.
// The other devices of the account keep their trusts. A Redis error at the delete does not stop
// the log out.
import { loginTrustIndexKey, loginTrustRecordKey } from '@prb/accounts';
import { cookieText } from '@prb/http';
import { describe, expect, it, vi } from 'vitest';
import { TRUST_COOKIE, makeTrustValue } from '../src/common/login-trust/trust-cookie.js';
import {
  P1,
  P2,
  SESSION,
  SESSION_COOKIE,
  eventsOf,
  expectError,
  expectNoSecret,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { IPA, IPB, IPC, expectRefused, runtimeOf } from './login-lock-world.js';
import {
  TRUST_CLEAR,
  TRUST_RECORD_KEY,
  jar,
  lock,
  loginOn,
  redisCommands,
  sendOn,
  tokenOfValue,
  trustDump,
  trustOf,
  type Jar,
} from './login-trust-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const A1_LOGIN = '9876500001';
const A2_LOGIN = '9876500002';
const PREFIX = 'login:trust:';
const SESSION_CLEAR = cookieText(SESSION_COOKIE, '', { maxAgeSeconds: 0 });

async function setUp() {
  const w = world();
  w.configure(BOT_FREE);
  const a1 = await w.seedA1();
  const c = await w.c();
  return { w, a1, c };
}

// A normal sign-in on the device at T0-600 (the session is still valid at T0). Gives the trust
// value.
async function signIn(
  c: ApiApp,
  w: AccountWorld,
  device: Jar,
  options: { login?: string; password?: string; ip?: string } = {},
): Promise<string> {
  w.at(-600);
  const res = await loginOn(
    c,
    device,
    options.login ?? A1_LOGIN,
    options.password ?? P1,
    options.ip ?? IPA,
  );
  expect(res.status).toBe(200);
  const value = trustOf(res);
  if (value === undefined) throw new Error('no trust cookie');
  return value;
}

function keyDeps(c: ApiApp): { hmacKey: string; prefix: string } {
  return { hmacKey: runtimeOf(c).config.sessionHmacKey, prefix: PREFIX };
}

async function recordKeys(w: AccountWorld): Promise<string[]> {
  return (await w.keys(`${PREFIX}*`)).filter((key) => TRUST_RECORD_KEY.test(key));
}

// The log out on the device at T0: 204, the clear of the session cookie and of the trust cookie.
async function logOut(c: ApiApp, w: AccountWorld, device: Jar) {
  w.at(0);
  const out = await sendOn(c, device, 'delete', SESSION, { ip: IPA });
  expect(out.status).toBe(204);
  expect(setCookiesOf(out)).toEqual([SESSION_CLEAR, TRUST_CLEAR]);
  expect(device.trust()).toBeUndefined();
  return out;
}

describe('the log out ends the trust of the device of a candidate', () => {
  it('TC-R1-70-39 (a) the own trust: the record and its index entry go, the other device keeps its trust', async () => {
    const { w, a1, c } = await setUp();
    const d1 = jar();
    const d2 = jar();
    const ta1 = await signIn(c, w, d1);
    await signIn(c, w, d2, { ip: IPB });
    const index = loginTrustIndexKey(keyDeps(c), a1.id);
    const record = loginTrustRecordKey(keyDeps(c), tokenOfValue(ta1));
    expect(await w.redis.zscore(index, record)).not.toBeNull();
    expect(await recordKeys(w)).toHaveLength(2);
    const counts = await w.auditCounts();

    await logOut(c, w, d1);
    expect(await w.redis.exists(record)).toBe(0);
    expect(await w.redis.zscore(index, record)).toBeNull();
    expect(await w.redis.zcard(index)).toBe(1);
    expect(await recordKeys(w)).toHaveLength(1);
    const lines = eventsOf(c, 'login_trust_revoked');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ accountId: a1.id, by: 'logout' });
    expect(eventsOf(c, 'logout')).toHaveLength(1);
    expect(await w.auditCounts()).toEqual(counts);
    expectNoSecret(c.logs.text, [ta1, tokenOfValue(ta1)]);

    // A copy of the old value does not pass a lock; the trust of D2 does.
    await lock(c, w, A1_LOGIN, { at: 1 });
    w.at(2);
    expectRefused(await loginOn(c, jar({ [TRUST_COOKIE]: ta1 }), A1_LOGIN, P1, IPA), 59);
    expect((await loginOn(c, d2, A1_LOGIN, P1, IPB)).status).toBe(200);
  });

  it('TC-R1-70-39 (b) a trust cookie of another account changes nothing in Redis', async () => {
    const { w, c } = await setUp();
    const a2 = await w.seedA2();
    const d1 = jar();
    await signIn(c, w, d1);
    const ta2 = await signIn(c, w, jar(), { login: A2_LOGIN, password: P2, ip: IPC });
    d1.set(TRUST_COOKIE, ta2);
    const before = await trustDump(w.redis, PREFIX);

    await logOut(c, w, d1);
    expect(await trustDump(w.redis, PREFIX)).toBe(before);
    expect(eventsOf(c, 'login_trust_revoked')).toEqual([]);
    expect(
      await runtimeOf(c).loginTrust.check(tokenOfValue(ta2), {
        id: a2.id,
        passwordHash: a2.passwordHash,
      }),
    ).toBe(true);
  });

  it('TC-R1-70-39 (c) a forged trust cookie runs no trust command and changes nothing', async () => {
    const { w, a1, c } = await setUp();
    const forged = (value: string): string[] => [
      `${value.slice(0, -1)}${value.endsWith('A') ? 'B' : 'A'}`, // the signature of TA1 changed
      makeTrustValue('another-key-of-32-characters-or-more').value, // signed with another key
    ];
    const ta1 = await signIn(c, w, jar());
    for (const value of forged(ta1)) {
      const d1 = jar();
      await signIn(c, w, d1, { ip: IPB });
      d1.set(TRUST_COOKIE, value);
      const before = await trustDump(w.redis, PREFIX);
      const spy = redisCommands(c);
      try {
        await logOut(c, w, d1);
      } finally {
        spy.restore();
      }
      expect(spy.trustCount()).toBe(0);
      expect(await trustDump(w.redis, PREFIX)).toBe(before);
    }
    expect(eventsOf(c, 'login_trust_revoked')).toEqual([]);
    expect(
      await runtimeOf(c).loginTrust.check(tokenOfValue(ta1), {
        id: a1.id,
        passwordHash: a1.passwordHash,
      }),
    ).toBe(true);
  });

  it('TC-R1-70-39 (d) a log out with no trust cookie still clears the trust cookie', async () => {
    const { w, c } = await setUp();
    const signed = jar();
    await signIn(c, w, signed);
    const d1 = jar({ [SESSION_COOKIE]: signed.get(SESSION_COOKIE) ?? '' });
    const before = await trustDump(w.redis, PREFIX);
    const spy = redisCommands(c);
    try {
      await logOut(c, w, d1);
    } finally {
      spy.restore();
    }
    expect(spy.trustCount()).toBe(0);
    expect(await trustDump(w.redis, PREFIX)).toBe(before);
    expect(eventsOf(c, 'login_trust_revoked')).toEqual([]);
  });

  it('TC-R1-70-39 (e) a Redis error at the trust delete: the session ends, the cookie is cleared, 1 error line', async () => {
    const { w, a1, c } = await setUp();
    const d1 = jar();
    const ta1 = await signIn(c, w, d1);
    const session = d1.get(SESSION_COOKIE) ?? '';
    vi.spyOn(runtimeOf(c).loginTrust, 'revoke').mockRejectedValueOnce(
      Object.assign(new Error('redis down'), { code: 'ECONNRESET' }),
    );

    await logOut(c, w, d1);
    expectError(
      await c.send('get', SESSION, { cookie: `${SESSION_COOKIE}=${session}` }),
      401,
      'unauthorized',
    );
    const errors = eventsOf(c, 'login_trust_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ accountId: a1.id, by: 'logout' });
    expect(eventsOf(c, 'login_trust_revoked')).toEqual([]);
    expect(eventsOf(c, 'logout')).toHaveLength(1);
    expectNoSecret(c.logs.text, [ta1, tokenOfValue(ta1), session]);
  });
});
