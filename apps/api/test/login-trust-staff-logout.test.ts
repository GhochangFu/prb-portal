// The staff log out ends the trust of that device (R1-70, owner decision Q4 = b): the route reads
// the staff trust cookie of the request (as step 1 and step 2 do), deletes its record and its index
// entry only when the trust is of the account of the session, and always clears the trust cookie.
// The other devices of the account keep their trusts. A Redis error at the delete does not stop
// the log out. The audit row staff.logout of R1-07 does not change.
import { loginTrustIndexKey, loginTrustRecordKey } from '@prb/accounts';
import { describe, expect, it, vi } from 'vitest';
import { STAFF_TRUST_COOKIE, makeTrustValue } from '../src/common/login-trust/trust-cookie.js';
import { IPC } from './login-lock-staff-world.js';
import {
  jar,
  lockStaff,
  staffRedisCommands,
  staffSendOn,
  staffSignIn,
  step1On,
  type Jar,
} from './login-trust-staff-world.js';
import { STAFF_TRUST_CLEAR, tokenOfValue, trustDump } from './login-trust-world.js';
import {
  IPA,
  IPB,
  ME,
  SESSION,
  STAFF_COOKIE,
  eventsOf,
  expectError,
  expectNoSecret,
  setCookiesOf,
  type ApiApp,
  type StaffWorld,
  useStaffWorld,
} from './staff-world.js';

const world = useStaffWorld();
const PREFIX = 'staff:trust:';
const CLEARED = `${STAFF_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
const RECORD_KEY = /^staff:trust:[0-9a-f]{64}$/;

function keyDeps(m: ApiApp): { hmacKey: string; prefix: string } {
  return { hmacKey: m.runtime().config.sessionHmacKey, prefix: PREFIX };
}

async function recordKeys(w: StaffWorld): Promise<string[]> {
  return (await w.keys(`${PREFIX}*`)).filter((key) => RECORD_KEY.test(key));
}

// The log out on the device at T0: 204, the clear of the session cookie and of the trust cookie.
async function logOut(m: ApiApp, w: StaffWorld, device: Jar) {
  w.at(0);
  const out = await staffSendOn(m, device, 'delete', SESSION, { ip: IPA });
  expect(out.status).toBe(204);
  expect(setCookiesOf(out)).toEqual([CLEARED, STAFF_TRUST_CLEAR]);
  expect(device.staffTrust()).toBeUndefined();
  return out;
}

describe('the staff log out ends the trust of the device', () => {
  it('TC-R1-70-49 (a) the own trust: the record and its index entry go, the other device keeps its trust', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const d1 = jar();
    const d2 = jar();
    const tu1 = await staffSignIn(m, w, d1, pu1, IPA, -600);
    await staffSignIn(m, w, d2, pu1, IPB, -570);
    const index = loginTrustIndexKey(keyDeps(m), pu1.account.id);
    const record = loginTrustRecordKey(keyDeps(m), tokenOfValue(tu1));
    expect(await w.redis.zscore(index, record)).not.toBeNull();
    expect(await recordKeys(w)).toHaveLength(2);
    const counts = await w.auditCounts();

    await logOut(m, w, d1);
    expect(await w.redis.exists(record)).toBe(0);
    expect(await w.redis.zscore(index, record)).toBeNull();
    expect(await w.redis.zcard(index)).toBe(1);
    expect(await recordKeys(w)).toHaveLength(1);
    const lines = eventsOf(m, 'staff_login_trust_revoked');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ accountId: pu1.account.id, by: 'logout' });
    expect(eventsOf(m, 'staff_logout')).toHaveLength(1);
    // Only the staff.logout row of R1-07, with no trust data.
    expect(await w.auditCounts()).toEqual({ event: counts.event + 1, change: counts.change });
    const rows = await w.auditEvents('staff.logout');
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('trust');
    expectNoSecret(m.logs.text, [tu1, tokenOfValue(tu1)]);

    // A copy of the old value does not pass a lock; the trust of D2 does.
    await lockStaff(m, w, pu1.account.email, { at: 1 });
    w.at(2);
    const copy = await step1On(
      m,
      jar({ [STAFF_TRUST_COOKIE]: tu1 }),
      pu1.account.email,
      pu1.password,
      IPA,
    );
    expectError(copy, 429, 'too_many_requests');
    expect(copy.headers['retry-after']).toBe('59');
    const trusted = await step1On(m, d2, pu1.account.email, pu1.password, IPB);
    expect(trusted.status).toBe(200);
  });

  it('TC-R1-70-49 (b) a trust cookie of another account changes nothing in Redis', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const d1 = jar();
    await staffSignIn(m, w, d1, pu1, IPA, -600);
    const ts1 = await staffSignIn(m, w, jar(), sa1, IPC, -600);
    d1.set(STAFF_TRUST_COOKIE, ts1);
    const before = await trustDump(w.redis, PREFIX);

    await logOut(m, w, d1);
    expect(await trustDump(w.redis, PREFIX)).toBe(before);
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);
    expect(
      await m.runtime().loginTrust.check(tokenOfValue(ts1), {
        id: sa1.account.id,
        passwordHash: sa1.account.passwordHash,
      }),
    ).toBe(true);
  });

  it('TC-R1-70-49 (c) a forged trust cookie runs no trust command and changes nothing', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const tu1 = await staffSignIn(m, w, jar(), pu1, IPA, -600);
    const values = [
      `${tu1.slice(0, -1)}${tu1.endsWith('A') ? 'B' : 'A'}`, // the signature of TU1 changed
      makeTrustValue('another-key-of-32-characters-or-more').value, // signed with another key
    ];
    let at = -570;
    for (const value of values) {
      const d1 = jar();
      await staffSignIn(m, w, d1, pu1, IPB, at);
      at += 30;
      d1.set(STAFF_TRUST_COOKIE, value);
      const before = await trustDump(w.redis, PREFIX);
      const spy = staffRedisCommands(m);
      try {
        await logOut(m, w, d1);
      } finally {
        spy.restore();
      }
      expect(spy.trustCount()).toBe(0);
      expect(await trustDump(w.redis, PREFIX)).toBe(before);
    }
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);
    expect(
      await m.runtime().loginTrust.check(tokenOfValue(tu1), {
        id: pu1.account.id,
        passwordHash: pu1.account.passwordHash,
      }),
    ).toBe(true);
  });

  it('TC-R1-70-49 (d) a log out with no trust cookie, or with no session, still clears the trust cookie', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const signed = jar();
    const tu1 = await staffSignIn(m, w, signed, pu1, IPA, -600);
    const before = await trustDump(w.redis, PREFIX);
    const spy = staffRedisCommands(m);
    try {
      // No trust cookie.
      await logOut(m, w, jar({ [STAFF_COOKIE]: signed.get(STAFF_COOKIE) ?? '' }));
      expect(spy.trustCount()).toBe(0);
      // No session cookie, and the valid trust cookie of PU1: no account, so no trust ends.
      await logOut(m, w, jar({ [STAFF_TRUST_COOKIE]: tu1 }));
    } finally {
      spy.restore();
    }
    expect(spy.trustCount()).toBe(0);
    expect(await trustDump(w.redis, PREFIX)).toBe(before);
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);
  });

  it('TC-R1-70-49 (e) a Redis error at the trust delete: the session ends, the cookie is cleared, 1 error line', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const d1 = jar();
    const tu1 = await staffSignIn(m, w, d1, pu1, IPA, -600);
    const session = d1.get(STAFF_COOKIE) ?? '';
    const counts = await w.auditCounts();
    vi.spyOn(m.runtime().loginTrust, 'revoke').mockRejectedValueOnce(
      Object.assign(new Error('redis down'), { code: 'ECONNRESET' }),
    );

    await logOut(m, w, d1);
    expectError(
      await m.send('get', ME, { cookie: `${STAFF_COOKIE}=${session}` }),
      401,
      'unauthorized',
    );
    const errors = eventsOf(m, 'staff_login_trust_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ accountId: pu1.account.id, by: 'logout' });
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);
    expect(eventsOf(m, 'staff_logout')).toHaveLength(1);
    expect(await w.auditCounts()).toEqual({ event: counts.event + 1, change: counts.change });
    expectNoSecret(m.logs.text, [tu1, tokenOfValue(tu1), session]);
  });
});
