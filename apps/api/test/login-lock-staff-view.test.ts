// The login lock in the read of 1 staff account (R1-46): GET /admin/v1/staff/:id has loginLock
// { lockedSeconds, failures } (the account counter of step 1 and the second factor), and the list
// does not have it.
import { describe, expect, it } from 'vitest';
import { IPC, ipn, step1Of, wrongCodes } from './login-lock-staff-world.js';
import { IPA, Q2, SECOND_FACTOR, STAFF, expectError, useStaffWorld } from './staff-world.js';

const world = useStaffWorld();

describe('loginLock in the read of 1 staff account', () => {
  it('TC-R1-46-44 a super admin sees the login lock of 1 account, and the list does not have it', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const pu3 = await w.seed('PU3');
    const pa1 = await w.seed('PA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPC });
    for (let n = 1; n <= 3; n += 1) {
      expectError(await step1Of(m, pu2.account.email, Q2, ipn(n)), 401, 'unauthorized');
    }
    for (let n = 1; n <= 20; n += 1) {
      expectError(await step1Of(m, pa1.account.email, Q2, ipn(n)), 401, 'unauthorized');
    }
    for (let n = 0; n < 5; n += 1) {
      expectError(await step1Of(m, pu3.account.email, Q2, IPA), 401, 'unauthorized');
    }
    w.at(10);
    const before = await w.auditCounts();
    const bodies: unknown[] = [];
    const expected: [string, { lockedSeconds: number; failures: number }][] = [
      [pu1.account.id, { lockedSeconds: 0, failures: 0 }],
      [pu2.account.id, { lockedSeconds: 0, failures: 3 }],
      [pa1.account.id, { lockedSeconds: 50, failures: 20 }],
      // The pair delay of IPA (60 s from T0) shows too (R1-46 owner review).
      [pu3.account.id, { lockedSeconds: 50, failures: 5 }],
    ];
    for (const [id, loginLock] of expected) {
      const res = await m.send('get', `${STAFF}/${id}`, { cookie, ip: IPC });
      expect(res.status).toBe(200);
      expect((res.body as { loginLock: unknown }).loginLock).toStrictEqual(loginLock);
      bodies.push(res.body);
    }
    const list = await m.send('get', STAFF, { cookie, ip: IPC });
    expect(list.status).toBe(200);
    for (const item of list.body as Record<string, unknown>[]) {
      expect(item).not.toHaveProperty('loginLock');
    }
    bodies.push(list.body);
    expect(await w.auditCounts()).toEqual({ event: before.event + 5, change: before.change });
    expect(await w.auditEvents('staff.read')).toHaveLength(4);
    expect(await w.auditEvents('staff.list_read')).toHaveLength(1);
    for (const body of bodies) {
      const text = JSON.stringify(body);
      expect(text).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
      expect(text).not.toContain('$argon2id$');
    }
  });

  it('TC-R1-46-44 (second factor) the lock of the second factor shows in loginLock', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const { res, pending } = await w.step1(m, pu2, { ip: IPA });
    expect(res.status).toBe(200);
    if (pending === undefined || pu2.totpSecret === null) throw new Error('no pending cookie');
    for (const value of wrongCodes(pu2.totpSecret, w.step(), 5)) {
      const second = await m.send('post', SECOND_FACTOR, {
        body: { code: value },
        cookie: pending,
        ip: IPA,
      });
      expectError(second, 401, 'second_factor_invalid');
    }
    w.at(100);
    const cookie = await w.login(m, sa1, { ip: IPC });
    const one = await m.send('get', `${STAFF}/${pu2.account.id}`, { cookie, ip: IPC });
    expect(one.status).toBe(200);
    expect((one.body as { loginLock: unknown }).loginLock).toStrictEqual({
      lockedSeconds: 800,
      failures: 5,
    });
  });
});
