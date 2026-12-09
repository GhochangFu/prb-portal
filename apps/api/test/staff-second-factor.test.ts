// Login step 2 of the admin group M (R1-07): the TOTP code. A right code gives the session and 1
// audit event staff.login; the window s-1 to s+1; a code is valid 1 time; no fixed code; the lock
// of the second factor; the end of the pending state; the pending state is bound to 1 account; the
// bounds of the body.
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  IPA,
  IPB,
  ME,
  PENDING_COOKIE,
  Q1,
  SECOND_FACTOR,
  SESSION_SET_COOKIE,
  code,
  eventsOf,
  records,
  newSecret,
  expectActor,
  expectError,
  setCookiesOf,
  staffSessionKeys,
  stepOf,
  tokenIn,
  useStaffWorld,
  type ApiApp,
  type Seeded,
  type StaffWorld,
  T0,
} from './staff-world.js';

const world = useStaffWorld();

// Step 1 of the account. Expects 200. Gives the Cookie header text of the pending cookie.
async function pendingOf(
  w: StaffWorld,
  m: ApiApp,
  seeded: Seeded,
  options: { ip?: string } = {},
): Promise<string> {
  const { res, pending } = await w.step1(m, seeded, options);
  expect(res.status).toBe(200);
  if (pending === undefined) throw new Error('no pending cookie');
  return pending;
}

function secretOf(seeded: Seeded): string {
  if (seeded.totpSecret === null) throw new Error('no 2FA');
  return seeded.totpSecret;
}

// The count of the second-factor tries of the account in Redis (the field count of the 1 key
// staff:try:2f:<h>), 0 when there is no key.
async function secondFactorCount(w: StaffWorld): Promise<number> {
  const keys = await w.keys('staff:try:2f:*');
  expect(keys.length).toBeLessThanOrEqual(1);
  const [key] = keys;
  if (key === undefined) return 0;
  return Number((await w.redis.hget(key, 'count')) ?? '0');
}

describe('login step 2', () => {
  it('TC-R1-07-27 a right TOTP code gives the session and 1 audit event staff.login', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    w.at(10);
    const pending = await pendingOf(w, m, sa1);
    const before = await w.auditCounts();
    w.at(12);
    const s0 = stepOf(T0);
    const res = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secretOf(sa1), s0) },
      cookie: pending,
    });
    expect(res.status).toBe(204);
    const token = tokenIn(res, SESSION_SET_COOKIE);
    expect(token).toBeDefined();
    expect(setCookiesOf(res)).toContain(
      `${PENDING_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    );
    expect(await w.keys('staff:pend:*')).toEqual([]);
    const me = await m.send('get', ME, { cookie: `__Host-prb_staff=${token ?? ''}` });
    expect(me.status).toBe(200);
    expect((me.body as { role: string }).role).toBe('super_admin');
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    const events = await w.auditEvents('staff.login');
    expect(events).toHaveLength(1);
    const [event] = events;
    expectActor(event ?? {}, sa1.account, IPA, res);
    expect(event).toMatchObject({ object_type: 'staff_account', object_id: sa1.account.id });
  });

  it('TC-R1-07-27 (clean-up failure) a failed end of the pending state after the commit gives the session and 1 log line', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const pending = await pendingOf(w, m, sa1);
    const { pending: store } = m.runtime();
    const spy = vi.spyOn(store, 'end').mockRejectedValueOnce(new Error('redis down'));
    const res = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secretOf(sa1), w.step()) },
      cookie: pending,
    });
    spy.mockRestore();
    expect(res.status).toBe(204);
    const token = tokenIn(res, SESSION_SET_COOKIE) ?? '';
    expect(token).not.toBe('');
    expect((await m.send('get', ME, { cookie: `__Host-prb_staff=${token}` })).status).toBe(200);
    expect(await w.auditEvents('staff.login')).toHaveLength(1);
    const lines = eventsOf(m, 'staff_login_cleanup_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ requestId: res.headers['x-request-id'] });
    expect(eventsOf(m, 'staff_login_error')).toEqual([]);
    const text = JSON.stringify(records(m));
    expect(text).not.toContain(token);
    expect(text).not.toContain(pending.slice(PENDING_COOKIE.length + 1));
  });

  it('TC-R1-07-28 the steps s-1 and s+1 pass, s-2 and s+2 do not', async () => {
    const w = world();
    const s0 = stepOf(T0);
    const offsets = [-1, 1, -2, 2];
    const accounts: Seeded[] = [];
    let number = 10;
    for (const offset of offsets) {
      // A refused code must not be 1 of the 3 accepted codes of the same secret: else the test
      // takes another account with another secret.
      for (;;) {
        number += 1;
        const seeded = await w.seedAccount({
          email: `sa${String(number)}@prb.example.test`,
          name: 'TEST ADMIN',
          role: 'super_admin',
          enrolled: true,
        });
        const secret = secretOf(seeded);
        const accepted = [s0 - 1, s0, s0 + 1].map((step) => code(secret, step));
        if (Math.abs(offset) === 1 || !accepted.includes(code(secret, s0 + offset))) {
          accounts.push(seeded);
          break;
        }
      }
    }
    const m = await w.m();
    const pendings: string[] = [];
    for (const seeded of accounts) pendings.push(await pendingOf(w, m, seeded));
    for (const [index, offset] of offsets.entries()) {
      const seeded = accounts[index];
      if (seeded === undefined) throw new Error('no account');
      const res = await m.send('post', SECOND_FACTOR, {
        body: { code: code(secretOf(seeded), s0 + offset) },
        cookie: pendings[index] ?? '',
      });
      if (Math.abs(offset) === 1) {
        expect(res.status, String(offset)).toBe(204);
      } else {
        expectError(res, 401, 'second_factor_invalid');
        expect(tokenIn(res, SESSION_SET_COOKIE)).toBeUndefined();
      }
    }
    expect(await staffSessionKeys(w)).toHaveLength(2);
  });

  it('TC-R1-07-29 a TOTP code is valid 1 time', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const secret = secretOf(sa1);
    const s0 = stepOf(T0);
    const m = await w.m();
    await w.login(m, sa1);
    w.at(5);
    const pending = await pendingOf(w, m, sa1);
    w.at(6);
    expectError(
      await m.send('post', SECOND_FACTOR, { body: { code: code(secret, s0) }, cookie: pending }),
      401,
      'second_factor_invalid',
    );
    w.at(7);
    expectError(
      await m.send('post', SECOND_FACTOR, {
        body: { code: code(secret, s0 - 1) },
        cookie: pending,
      }),
      401,
      'second_factor_invalid',
    );
    expect(await secondFactorCount(w)).toBe(2);
    w.at(31);
    const res = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secret, s0 + 1) },
      cookie: pending,
    });
    expect(res.status).toBe(204);
  });

  it('TC-R1-07-30 2 requests with the same code: exactly 1 session', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const pendingA = await pendingOf(w, m, sa1, { ip: IPA });
    const pendingB = await pendingOf(w, m, sa1, { ip: IPB });
    const body = { code: code(secretOf(sa1), w.step()) };
    const answers = await Promise.all([
      m.send('post', SECOND_FACTOR, { body, cookie: pendingA, ip: IPA }),
      m.send('post', SECOND_FACTOR, { body, cookie: pendingB, ip: IPB }),
    ]);
    const statuses = answers.map((res) => res.status).sort();
    expect(statuses).toEqual([204, 401]);
    const refused = answers.find((res) => res.status === 401);
    if (refused === undefined) throw new Error('no refused answer');
    expectError(refused, 401, 'second_factor_invalid');
    expect(answers.filter((res) => tokenIn(res, SESSION_SET_COOKIE) !== undefined)).toHaveLength(1);
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expect(await w.auditEvents('staff.login')).toHaveLength(1);
  });

  it('TC-R1-07-31 000000, 666666 and 123456 give no session for any role', async () => {
    const w = world();
    // Each role that can log in to the admin group (a vle_operator cannot: TC-R1-07-19).
    const names = ['SA1', 'SA2', 'PA1', 'PU1'] as const;
    const accounts: Seeded[] = [];
    for (const name of names) accounts.push(await w.seed(name));
    const fixed = ['000000', '666666', '123456'];
    // A time T where no fixed code is a code of the steps s-1 to s+1 of a secret.
    let seconds = 0;
    for (;;) {
      const s = stepOf(T0 + seconds * 1000);
      const codes = accounts.flatMap((seeded) =>
        [s - 1, s, s + 1].map((step) => code(secretOf(seeded), step)),
      );
      if (!fixed.some((value) => codes.includes(value))) break;
      seconds += 90;
    }
    w.at(seconds);
    const m = await w.m();
    for (const [index, seeded] of accounts.entries()) {
      // 1 IP address for each account (planner decision P11).
      const ip = `203.0.113.${String(20 + index)}`;
      const pending = await pendingOf(w, m, seeded, { ip });
      for (const value of fixed) {
        expectError(
          await m.send('post', SECOND_FACTOR, { body: { code: value }, cookie: pending, ip }),
          401,
          'second_factor_invalid',
        );
      }
    }
    expect(await staffSessionKeys(w)).toEqual([]);
    expect(await w.auditEvents('staff.login')).toEqual([]);
  });

  it('TC-R1-07-32 5 wrong codes lock the second factor of the account for 900 s', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const secret = secretOf(sa1);
    const m = await w.m();
    const s = w.step();
    const accepted = [s - 1, s, s + 1].map((step) => code(secret, step));
    // 5 wrong codes: no code of the window.
    const wrong: string[] = [];
    for (let value = 100000; wrong.length < 5; value += 1) {
      if (!accepted.includes(String(value))) wrong.push(String(value));
    }
    const first = await pendingOf(w, m, sa1);
    for (const value of wrong.slice(0, 3)) {
      expectError(
        await m.send('post', SECOND_FACTOR, { body: { code: value }, cookie: first }),
        401,
        'second_factor_invalid',
      );
    }
    // A new pending does not set the count to 0.
    const second = await pendingOf(w, m, sa1);
    for (const value of wrong.slice(3)) {
      expectError(
        await m.send('post', SECOND_FACTOR, { body: { code: value }, cookie: second }),
        401,
        'second_factor_invalid',
      );
    }
    expect(eventsOf(m, 'staff_second_factor_locked')).toHaveLength(1);
    // The 5th wrong code ended the pending.
    expectError(
      await m.send('post', SECOND_FACTOR, { body: { code: code(secret, s) }, cookie: second }),
      401,
      'unauthorized',
    );
    w.at(10);
    const locked = (await w.step1(m, sa1, { password: Q1 })).res;
    expectError(locked, 429, 'too_many_requests');
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    w.at(910);
    await w.login(m, sa1);
    expect(eventsOf(m, 'staff_second_factor_locked')).toHaveLength(1);
  });

  it('TC-R1-07-32 (audit) each wrong code writes staff.second_factor_failed, and the lock staff.login_locked', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const secret = secretOf(sa1);
    const m = await w.m();
    const s = w.step();
    const accepted = [s - 1, s, s + 1].map((step) => code(secret, step));
    const wrong: string[] = [];
    for (let value = 100000; wrong.length < 5; value += 1) {
      if (!accepted.includes(String(value))) wrong.push(String(value));
    }
    const pending = await pendingOf(w, m, sa1, { ip: IPA });
    const before = await w.auditCounts();
    const answers: Awaited<ReturnType<ApiApp['send']>>[] = [];
    for (const value of wrong) {
      const res = await m.send('post', SECOND_FACTOR, { body: { code: value }, cookie: pending });
      expectError(res, 401, 'second_factor_invalid');
      answers.push(res);
    }
    expect(await w.auditCounts()).toEqual({ event: before.event + 6, change: before.change });
    const failed = await w.auditEvents('staff.second_factor_failed');
    expect(failed).toHaveLength(5);
    failed.forEach((row, index) => {
      const res = answers[index];
      if (res === undefined) throw new Error('no answer');
      expectActor(row, sa1.account, IPA, res);
      expect(row).toMatchObject({ object_type: 'staff_account', object_id: sa1.account.id });
    });
    const locked = await w.auditEvents('staff.login_locked');
    expect(locked).toHaveLength(1);
    const last = answers[4];
    if (last === undefined) throw new Error('no answer');
    expectActor(locked[0] ?? {}, sa1.account, IPA, last);
    expect(locked[0]?.new_value).toStrictEqual({ factor: 'second_factor' });
    // A locked step 1 writes no row.
    expectError((await w.step1(m, sa1)).res, 429, 'too_many_requests');
    expect((await w.auditCounts()).event).toBe(before.event + 6);
    expect(JSON.stringify(await w.auditEvents())).not.toContain(wrong[0]);
  });

  it('TC-R1-07-32 [step 1 order] a locked second factor gives 429 only after the right password', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const secret = secretOf(sa1);
    const m = await w.m();
    const s = w.step();
    const accepted = [s - 1, s, s + 1].map((step) => code(secret, step));
    const wrong: string[] = [];
    for (let value = 100000; wrong.length < 5; value += 1) {
      if (!accepted.includes(String(value))) wrong.push(String(value));
    }
    const pending = await pendingOf(w, m, sa1);
    for (const value of wrong) {
      expectError(
        await m.send('post', SECOND_FACTOR, { body: { code: value }, cookie: pending }),
        401,
        'second_factor_invalid',
      );
    }
    w.at(10);
    // A wrong password gives 401 as for an account with no lock: the answer does not show the
    // lock (and so the account).
    const refused = await w.step1(m, sa1, { password: `${sa1.password}x` });
    expectError(refused.res, 401, 'unauthorized');
    expect(refused.pending).toBeUndefined();
    // The right password gives 429.
    const locked = await w.step1(m, sa1);
    expectError(locked.res, 429, 'too_many_requests');
    expect(Number(locked.res.headers['retry-after'])).toBeGreaterThan(0);
    expect(locked.pending).toBeUndefined();
  });

  it('TC-R1-07-33 the pending state ends 300 s after step 1', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    const m = await w.m();
    const pending1 = await pendingOf(w, m, sa1);
    const pending2 = await pendingOf(w, m, sa2);
    w.at(299);
    const res1 = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secretOf(sa1), w.step()) },
      cookie: pending1,
    });
    expect(res1.status).toBe(204);
    w.at(300);
    const res2 = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secretOf(sa2), w.step()) },
      cookie: pending2,
    });
    expectError(res2, 401, 'unauthorized');
    expect(tokenIn(res2, SESSION_SET_COOKIE)).toBeUndefined();
    expect(await w.keys('staff:pend:*')).toEqual([]);
    expect(await staffSessionKeys(w)).toHaveLength(1);
  });

  it('TC-R1-07-34 the pending state is bound to 1 account', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const pending = await pendingOf(w, m, sa1);
    const s = w.step();
    // (a) The code of another account.
    const sa1Codes = [s - 1, s, s + 1].map((step) => code(secretOf(sa1), step));
    expect(sa1Codes).not.toContain(code(secretOf(pu1), s));
    expectError(
      await m.send('post', SECOND_FACTOR, {
        body: { code: code(secretOf(pu1), s) },
        cookie: pending,
      }),
      401,
      'second_factor_invalid',
    );
    const body = { code: code(secretOf(sa1), s) };
    // (b) A random token.
    const random = randomBytes(32).toString('base64url');
    expectError(
      await m.send('post', SECOND_FACTOR, { body, cookie: `${PENDING_COOKIE}=${random}` }),
      401,
      'unauthorized',
    );
    // (c) The token with 1 changed character.
    const token = pending.slice(PENDING_COOKIE.length + 1);
    const changed = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    expectError(
      await m.send('post', SECOND_FACTOR, { body, cookie: `${PENDING_COOKIE}=${changed}` }),
      401,
      'unauthorized',
    );
    // (d) No cookie.
    expectError(await m.send('post', SECOND_FACTOR, { body }), 401, 'unauthorized');
    expect(await staffSessionKeys(w)).toEqual([]);
  });

  it('TC-R1-07-35 the bounds of the body of step 2', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const pending = await pendingOf(w, m, sa1);
    const right = code(secretOf(sa1), w.step());
    // A text in the form of a recovery code, made at run time (TC-R1-07-05).
    const shape = newSecret();
    const recoveryCode = `${shape.slice(0, 4)}-${shape.slice(4, 8)}-${shape.slice(8, 12)}`;
    const bodies: unknown[] = [
      {},
      { code: '' },
      { code: '12345' },
      { code: '1234567' },
      { code: '12a456' },
      { code: 287082 },
      { code: right, recoveryCode },
      { code: right, role: 'super_admin' },
    ];
    for (const body of bodies) {
      expectError(
        await m.send('post', SECOND_FACTOR, { body, cookie: pending }),
        400,
        'bad_request',
      );
    }
    expect(await w.keys('staff:try:*')).toEqual([]);
    const res = await m.send('post', SECOND_FACTOR, { body: { code: right }, cookie: pending });
    expect(res.status).toBe(204);
  });
});
