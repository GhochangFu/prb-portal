// The recent second factor of a staff session (R1-105): each login that ends with a second factor
// marks its own session, and the renew route marks the session of the request. A value that is not
// a time never counts as recent.
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { staffAccountSubject } from '../src/staff/session/attempts.store.js';
import {
  SECOND_FACTOR,
  SESSION_SET_COOKIE,
  STAFF_COOKIE,
  code,
  eventsOf,
  expectError,
  tokenIn,
  useStaffWorld,
  type ApiApp,
  type Seeded,
} from './staff-world.js';

const world = useStaffWorld();

const RENEW = '/admin/v1/session/second-factor/renew';
const tokenOf = (cookie: string): string => cookie.slice(`${STAFF_COOKIE}=`.length);
const isRecent = (m: ApiApp, token: string): Promise<boolean> =>
  m.runtime().recentFactor.isRecent(token);

function secretOf(seeded: Seeded): string {
  if (seeded.totpSecret === null) throw new Error('no 2FA');
  return seeded.totpSecret;
}

function wrongCode(secret: string, step: number): string {
  const right = [-1, 0, 1].map((offset) => code(secret, step + offset));
  const wrong = ['000000', '000001', '000002', '000003'].find((text) => !right.includes(text));
  if (wrong === undefined) throw new Error('no wrong code');
  return wrong;
}

describe('the recent second factor of a staff session', () => {
  it('TC-R1-105-14 the login with a TOTP code, the enrolment and the login with a recovery code mark the session', async () => {
    const w = world();
    const m = await w.m();
    const sa1 = await w.seed('SA1');
    const totp = tokenOf(await w.login(m, sa1));
    expect(await isRecent(m, totp)).toBe(true);

    const fresh = await w.seedAccount({
      email: 'pa9@prb.example.test',
      name: 'TEST ADMIN',
      role: 'prb_admin',
      enrolled: false,
    });
    const { recoveryCodes, cookie } = await w.enrol(m, fresh);
    expect(await isRecent(m, tokenOf(cookie))).toBe(true);

    w.at(400);
    expect(await isRecent(m, totp)).toBe(false);
    expect(await isRecent(m, tokenOf(cookie))).toBe(false);
    const { pending } = await w.step1(m, fresh);
    if (pending === undefined) throw new Error('no pending cookie');
    const res = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: recoveryCodes[0] },
      cookie: pending,
    });
    expect(res.status, res.text).toBe(204);
    expect(await isRecent(m, tokenIn(res, SESSION_SET_COOKIE) ?? '')).toBe(true);
    // The other session of the account has no new mark.
    expect(await isRecent(m, tokenOf(cookie))).toBe(false);
  });

  it('TC-R1-105-14 a session with no second factor and a bad value are not recent', async () => {
    const w = world();
    const m = await w.m();
    const sa1 = await w.seed('SA1');
    expect(await isRecent(m, tokenOf(await w.sessionFor(m, sa1)))).toBe(false);
    expect(await isRecent(m, randomBytes(32).toString('base64url'))).toBe(false);

    const token = tokenOf(await w.login(m, sa1));
    const [key = '', ...more] = await w.keys('staff:2f:recent:*');
    expect(more).toEqual([]);
    expect(key).toMatch(/^staff:2f:recent:[0-9a-f]{64}$/);
    expect(await w.redis.get(key)).toBe(String(w.now().getTime()));
    const life = await w.redis.pttl(key);
    expect(life).toBeGreaterThan(300_000);
    expect(life).toBeLessThanOrEqual(360_000);
    for (const value of ['', 'x', 'NaN', 'Infinity', '1e99', '-1', ' ']) {
      await w.redis.set(key, value);
      expect(await isRecent(m, token), value).toBe(false);
    }
  });

  it('TC-R1-105-14 a failed mark of the login gives the session, which then needs the renew', async () => {
    const w = world();
    const m = await w.m();
    const sa1 = await w.seed('SA1');
    const spy = vi
      .spyOn(m.runtime().recentFactor, 'mark')
      .mockRejectedValueOnce(new Error('redis down'));
    const cookie = await w.login(m, sa1);
    spy.mockRestore();
    expect(await isRecent(m, tokenOf(cookie))).toBe(false);
    const lines = eventsOf(m, 'staff_recent_factor_failed');
    expect(lines).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain(tokenOf(cookie));
    w.at(60);
    const res = await m.send('post', RENEW, {
      cookie,
      body: { code: code(secretOf(sa1), w.step()) },
    });
    expect(res.status, res.text).toBe(204);
    expect(await isRecent(m, tokenOf(cookie))).toBe(true);
  });

  it('TC-R1-105-14 the renew marks only its own session, and the wrong codes lock it', async () => {
    const w = world();
    const m = await w.m();
    const sa1 = await w.seed('SA1');
    const other = await w.login(m, sa1);
    w.at(60);
    const cookie = await w.login(m, sa1);
    w.at(400);
    const right = { cookie, body: { code: code(secretOf(sa1), w.step()) } };
    expect((await m.send('post', RENEW, right)).status).toBe(204);
    expect(await isRecent(m, tokenOf(cookie))).toBe(true);
    expect(await isRecent(m, tokenOf(other))).toBe(false);
    // The same code again: refused, 1 failure.
    expectError(await m.send('post', RENEW, right), 401, 'second_factor_invalid');

    w.at(800);
    const { secondFactorTries, config } = m.runtime();
    const subject = staffAccountSubject(sa1.account.id);
    const wrong = { cookie, body: { code: wrongCode(secretOf(sa1), w.step()) } };
    const { failures } = await secondFactorTries.state(subject);
    for (let i = failures; i < config.loginMaxFailures; i += 1) {
      expectError(await m.send('post', RENEW, wrong), 401, 'second_factor_invalid');
    }
    const locks = await w.auditEvents('staff.login_locked');
    expect(locks.map((event) => event.new_value)).toEqual([{ factor: 'second_factor' }]);
    const failed = (await w.auditEvents('staff.second_factor_failed')).length;
    const locked = await m.send('post', RENEW, {
      cookie,
      body: { code: code(secretOf(sa1), w.step()) },
    });
    expectError(locked, 429, 'too_many_requests');
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    expect(await isRecent(m, tokenOf(cookie))).toBe(false);
    expect(await w.auditEvents('staff.second_factor_failed')).toHaveLength(failed);
  });
});
