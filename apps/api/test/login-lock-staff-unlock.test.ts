// The unlock of the login of a staff account (R1-46): POST /admin/v1/staff/:id/login-unlock by a
// super admin with a reason, 1 audit row staff.login_unlock, the refusals, the access check, 2
// unlocks at the same time, a failed audit write, and the unlock at the 2FA reset.
import { randomUUID } from 'node:crypto';
import { createStaffLoginUnlock } from '@prb/staff';
import { describe, expect, it } from 'vitest';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import { IPC, ipn, step1Of, wrongCodes } from './login-lock-staff-world.js';
import {
  IPA,
  IPB,
  Q2,
  SECOND_FACTOR,
  STAFF,
  eventsOf,
  expectActor,
  expectError,
  useStaffWorld,
  withBlockedAudit,
  type ApiApp,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

function unlock(
  m: ApiApp,
  cookie: string | undefined,
  id: string,
  body: unknown,
  options: { ip?: string; origin?: string } = {},
): ReturnType<ApiApp['send']> {
  return m.send('post', `${STAFF}/${id}/login-unlock`, {
    body,
    ip: options.ip ?? IPC,
    ...(cookie === undefined ? {} : { cookie }),
    ...(options.origin === undefined ? {} : { origin: options.origin }),
  });
}

// The Given of TC-R1-46-45 for an account: 5 wrong step 1 from IPA at T0; at T0+60, 1 more from
// IPA (a pair delay of 120 s) and 14 from IPN(1) to IPN(14) (the account lock to T0+120).
async function lockLikeGiven(w: StaffWorld, m: ApiApp, seeded: Seeded): Promise<void> {
  w.at(0);
  for (let n = 0; n < 5; n += 1) {
    expectError(await step1Of(m, seeded.account.email, Q2, IPA), 401, 'unauthorized');
  }
  w.at(60);
  expectError(await step1Of(m, seeded.account.email, Q2, IPA), 401, 'unauthorized');
  for (let n = 1; n <= 14; n += 1) {
    expectError(await step1Of(m, seeded.account.email, Q2, ipn(n)), 401, 'unauthorized');
  }
}

// An account lock: 20 wrong step 1 from IPN(1) to IPN(20).
async function accountLock(m: ApiApp, seeded: Seeded): Promise<void> {
  for (let n = 1; n <= 20; n += 1) {
    expectError(await step1Of(m, seeded.account.email, Q2, ipn(n)), 401, 'unauthorized');
  }
}

// A second-factor lock: step 1 with the right password, then 5 wrong TOTP codes.
async function secondFactorLock(w: StaffWorld, m: ApiApp, seeded: Seeded): Promise<void> {
  const { res, pending } = await w.step1(m, seeded, { ip: IPB });
  expect(res.status).toBe(200);
  if (pending === undefined || seeded.totpSecret === null) throw new Error('no pending cookie');
  for (const value of wrongCodes(seeded.totpSecret, w.step(), 5)) {
    const second = await m.send('post', SECOND_FACTOR, {
      body: { code: value },
      cookie: pending,
      ip: IPB,
    });
    expectError(second, 401, 'second_factor_invalid');
  }
}

// Each key staff:lim:* with its hash, or its text for an audit mark (staff:lim:m:, TC-R1-46-73).
async function limitState(w: StaffWorld): Promise<Record<string, unknown>> {
  const state: Record<string, unknown> = {};
  for (const key of await w.keys('staff:lim:*')) {
    state[key] = key.startsWith('staff:lim:m:')
      ? await w.redis.get(key)
      : await w.redis.hgetall(key);
  }
  return state;
}

describe('the login unlock of a staff account', () => {
  it('TC-R1-46-45 a super admin clears the login lock with a reason, and 1 audit row records it', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPC });
    await secondFactorLock(w, m, pu2);
    await lockLikeGiven(w, m, pu1);
    w.at(65);
    const changes = await w.auditChanges();
    const res = await unlock(m, cookie, pu1.account.id, { reason: 'Ticket 5521, user called' });
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    const rows = await w.auditEvents('staff.login_unlock');
    expect(rows).toHaveLength(1);
    expectActor(rows[0] ?? {}, sa1.account, IPC, res);
    expect(rows[0]).toMatchObject({
      object_type: 'staff_account',
      object_id: pu1.account.id,
      reason: 'Ticket 5521, user called',
    });
    // The longest rest: the pair delay of IPA (120 s from T0+60), not the account lock (55 s).
    expect(rows[0]?.old_value).toStrictEqual({ lockedSeconds: 115, failures: 20 });
    expect(rows[0]?.new_value).toStrictEqual({ by: 'unlock' });
    expect(await w.auditChanges()).toEqual(changes);
    expect((await w.step1(m, pu1, { ip: IPA })).res.status).toBe(200);
    await w.login(m, pu1, { ip: IPA });

    const second = await unlock(m, cookie, pu2.account.id, { reason: 'Ticket 5522' });
    expect(second.status).toBe(204);
    expect(await w.auditEvents('staff.login_unlock')).toHaveLength(2);
    await w.login(m, pu2, { ip: IPB });
    const lines = eventsOf(m, 'staff_login_unlock');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ accountId: sa1.account.id, targetId: pu1.account.id });
    expect(lines[1]).toMatchObject({ accountId: sa1.account.id, targetId: pu2.account.id });
    expect(m.logs.text).not.toContain('Ticket 5521');
  });

  it('TC-R1-46-46 the unlock refuses no change, the own account, a bad reason, a bad target and another Origin', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPC });
    for (let n = 1; n <= 3; n += 1) {
      expectError(await step1Of(m, pu2.account.email, Q2, ipn(n)), 401, 'unauthorized');
    }
    for (let n = 0; n < 3; n += 1) {
      expectError(await step1Of(m, sa1.account.email, Q2, ipn(1)), 401, 'unauthorized');
    }
    const refused = async (
      send: () => ReturnType<ApiApp['send']>,
      status: number,
      code: string,
    ): Promise<void> => {
      const counts = await w.auditCounts();
      const limits = await limitState(w);
      expectError(await send(), status, code);
      expect(await w.auditCounts()).toEqual(counts);
      expect(await limitState(w)).toEqual(limits);
    };
    await refused(() => unlock(m, cookie, pu1.account.id, { reason: 'x' }), 409, 'no_change');
    await refused(
      () => unlock(m, cookie, sa1.account.id, { reason: 'x' }),
      409,
      'self_change_refused',
    );
    expect((await m.runtime().loginLimit.state(`account:${sa1.account.id}`)).failures).toBe(3);
    await refused(() => unlock(m, cookie, pu2.account.id, {}), 422, 'reason_required');
    await refused(
      () => unlock(m, cookie, pu2.account.id, { reason: '   ' }),
      422,
      'reason_required',
    );
    const long = '𝔸'.repeat(1000);
    expect(Array.from(long)).toHaveLength(1000);
    await refused(
      () => unlock(m, cookie, pu2.account.id, { reason: `${long}z` }),
      400,
      'bad_request',
    );
    await refused(() => unlock(m, cookie, randomUUID(), { reason: 'x' }), 404, 'staff_not_found');
    await refused(() => unlock(m, cookie, 'abc', { reason: 'x' }), 400, 'bad_request');
    await refused(
      () => unlock(m, cookie, pu2.account.id, { reason: 'x', id: pu1.account.id }),
      400,
      'bad_request',
    );
    await refused(
      () =>
        unlock(
          m,
          cookie,
          pu2.account.id,
          { reason: 'x' },
          {
            origin: 'https://portal.prb.example.test',
          },
        ),
      403,
      'forbidden',
    );
    const ok = await unlock(m, cookie, pu2.account.id, { reason: long });
    expect(ok.status).toBe(204);
    expect(await w.auditEvents('staff.login_unlock')).toHaveLength(1);
    expect(await m.runtime().loginLimit.state(`account:${pu2.account.id}`)).toEqual({
      lockedSeconds: 0,
      failures: 0,
    });
  });

  it('TC-R1-46-47 only a super admin with a session can unlock or read the lock', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const vo1 = await w.seed('VO1');
    const m = await w.m();
    await accountLock(m, pu2);
    const asPa1 = await w.login(m, pa1, { ip: IPC });
    const asPu1 = await w.login(m, pu1, { ip: IPC });
    const asVo1 = await w.sessionFor(m, vo1);
    const { pending } = await w.step1(m, sa1, { ip: IPC });
    if (pending === undefined) throw new Error('no pending cookie');
    const counts = await w.auditCounts();
    const limits = await limitState(w);
    const body = { reason: 'Ticket 7001' };
    expectError(await unlock(m, asPa1, pu2.account.id, body), 403, 'forbidden');
    expectError(await unlock(m, asPu1, pu2.account.id, body), 403, 'forbidden');
    expect((await unlock(m, asVo1, pu2.account.id, body)).status).toBe(401);
    expectError(await unlock(m, undefined, pu2.account.id, body), 401, 'unauthorized');
    expectError(await unlock(m, pending, pu2.account.id, body), 401, 'unauthorized');
    expectError(
      await m.send('get', `${STAFF}/${pu2.account.id}`, { cookie: asPa1, ip: IPC }),
      403,
      'forbidden',
    );
    expect(await w.auditEvents('staff.login_unlock')).toEqual([]);
    expect(await w.auditCounts()).toEqual(counts);
    expect(await limitState(w)).toEqual(limits);
    const routes = m.app
      .get(StaffRouteCheck)
      .routes()
      .filter(
        (route) => route.method === 'POST' && route.path === '/admin/v1/staff/:id/login-unlock',
      );
    expect(routes).toHaveLength(1);
    expect(routes[0]?.isPublic).toBe(false);
    expect(routes[0]?.access).toEqual([
      { kind: 'permission', code: 'staff.manage', scope: { kind: 'all' } },
    ]);
  });

  it('TC-R1-46-48 2 unlocks at the same time give 1 audit row, and a failed audit write keeps the lock', async () => {
    const w = world();
    w.configure({ STAFF_LOGIN_IP_LIMIT: '1000' });
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const asSa1 = await w.login(m, sa1, { ip: IPC });
    const asSa2 = await w.login(m, sa2, { ip: IPC });
    const body = { reason: 'Ticket 8001' };
    for (let run = 0; run < 20; run += 1) {
      await accountLock(m, pu1);
      const rows = (await w.auditEvents('staff.login_unlock')).length;
      const answers = await Promise.all([
        unlock(m, asSa1, pu1.account.id, body),
        unlock(m, asSa2, pu1.account.id, body),
      ]);
      expect(answers.map((res) => res.status).sort()).toEqual([204, 409]);
      const conflict = answers.find((res) => res.status === 409);
      if (conflict === undefined) throw new Error('no 409');
      expectError(conflict, 409, 'no_change');
      expect(await w.keys('staff:lim:u:*')).toEqual([]);
      expectError(await unlock(m, asSa1, pu1.account.id, body), 409, 'no_change');
      expect(await w.keys('staff:lim:u:*')).toEqual([]);
      expect(await w.auditEvents('staff.login_unlock')).toHaveLength(rows + 1);
    }

    await accountLock(m, pu1);
    const rows = (await w.auditEvents('staff.login_unlock')).length;
    const failed = await withBlockedAudit(w, 'staff.login_unlock', () =>
      unlock(m, asSa1, pu1.account.id, body),
    );
    expectError(failed, 500, 'internal_error');
    expect(await w.keys('staff:lim:u:*')).toEqual([]);
    expect(await w.auditEvents('staff.login_unlock')).toHaveLength(rows);
    expectError((await w.step1(m, pu1, { ip: IPA })).res, 429, 'too_many_requests');
    const ok = await unlock(m, asSa1, pu1.account.id, body);
    expect(ok.status).toBe(204);
    expect(await w.keys('staff:lim:u:*')).toEqual([]);
    expect(await w.auditEvents('staff.login_unlock')).toHaveLength(rows + 1);
  });

  it('TC-R1-46-49 the 2FA reset clears the login lock and writes staff.login_unlock when a lock or a count was there', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    await lockLikeGiven(w, m, pu1);
    w.at(65);
    const res = await m.send('post', `${STAFF}/${pu1.account.id}/totp-reset`, {
      cookie,
      ip: IPA,
      body: { reason: 'Phone lost, ticket 4411' },
    });
    expect(res.status).toBe(204);
    expect(await w.auditEvents('staff.totp_reset')).toHaveLength(1);
    const rows = await w.auditEvents('staff.login_unlock');
    expect(rows).toHaveLength(1);
    expectActor(rows[0] ?? {}, sa1.account, IPA, res);
    expect(rows[0]).toMatchObject({
      object_type: 'staff_account',
      object_id: pu1.account.id,
      reason: 'Phone lost, ticket 4411',
    });
    // The longest rest: the pair delay of IPA (120 s from T0+60), not the account lock (55 s).
    expect(rows[0]?.old_value).toStrictEqual({ lockedSeconds: 115, failures: 20 });
    expect(rows[0]?.new_value).toStrictEqual({ by: 'totp_reset' });
    const step1 = (await w.step1(m, pu1, { ip: IPA })).res;
    expect(step1.status).toBe(200);
    expect(step1.body).toStrictEqual({ next: 'enrol' });

    const other = await m.send('post', `${STAFF}/${pu2.account.id}/totp-reset`, {
      cookie,
      ip: IPA,
      body: { reason: 'Phone lost, ticket 4412' },
    });
    expect(other.status).toBe(204);
    expect(await w.auditEvents('staff.totp_reset')).toHaveLength(2);
    expect(await w.auditEvents('staff.login_unlock')).toHaveLength(1);
  });

  it('TC-R1-46-72 a pair delay alone shows in loginLock, and the unlock and the 2FA reset clear it', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPC });
    // 5 wrong step 1 from IPA (a pair delay of 60 s), then the right password from IPB: the
    // account counter is 0, and the delay of IPA stays.
    w.at(0);
    for (const seeded of [pu1, pu2]) {
      for (let n = 0; n < 5; n += 1) {
        expectError(await step1Of(m, seeded.account.email, Q2, IPA), 401, 'unauthorized');
      }
    }
    w.at(1);
    for (const seeded of [pu1, pu2]) {
      expect((await w.step1(m, seeded, { ip: IPB })).res.status).toBe(200);
    }
    w.at(10);
    const read = await m.send('get', `${STAFF}/${pu1.account.id}`, { cookie, ip: IPC });
    expect(read.status).toBe(200);
    expect((read.body as { loginLock: unknown }).loginLock).toStrictEqual({
      lockedSeconds: 50,
      failures: 0,
    });
    expectError(await step1Of(m, pu1.account.email, Q2, IPA), 429, 'too_many_requests');

    const res = await unlock(m, cookie, pu1.account.id, { reason: 'Ticket 5523' });
    expect(res.status).toBe(204);
    const rows = await w.auditEvents('staff.login_unlock');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.old_value).toStrictEqual({ lockedSeconds: 50, failures: 0 });
    expect(rows[0]?.new_value).toStrictEqual({ by: 'unlock' });
    expect((await w.step1(m, pu1, { ip: IPA })).res.status).toBe(200);
    const after = await m.send('get', `${STAFF}/${pu1.account.id}`, { cookie, ip: IPC });
    expect((after.body as { loginLock: unknown }).loginLock).toStrictEqual({
      lockedSeconds: 0,
      failures: 0,
    });

    // The 2FA reset of PU2 clears the delay of IPA too, with 1 row { by: 'totp_reset' }.
    const reset = await m.send('post', `${STAFF}/${pu2.account.id}/totp-reset`, {
      cookie,
      ip: IPC,
      body: { reason: 'Phone lost, ticket 4413' },
    });
    expect(reset.status).toBe(204);
    const all = await w.auditEvents('staff.login_unlock');
    expect(all).toHaveLength(2);
    expect(all[1]?.object_id).toBe(pu2.account.id);
    expect(all[1]?.old_value).toStrictEqual({ lockedSeconds: 50, failures: 0 });
    expect(all[1]?.new_value).toStrictEqual({ by: 'totp_reset' });
    expect((await w.step1(m, pu2, { ip: IPA })).res.status).toBe(200);
  });

  it('TC-R1-46-74 (api) the clear of the break-glass command uses the keys of the API: the account lock, the pair delays and the second factor go', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPC });
    w.at(0);
    await secondFactorLock(w, m, pu1);
    await lockLikeGiven(w, m, pu1);
    w.at(70);
    const runtime = m.runtime();
    const { config } = runtime;
    const login = createStaffLoginUnlock(
      runtime.redis,
      {
        hmacKey: config.sessionHmacKey,
        windowSeconds: config.loginFailureWindowSeconds,
        lockSeconds: config.loginLockSeconds,
        accountLockSeconds: config.loginAccountLockSeconds,
      },
      runtime.now,
    );
    expect(await login.held(pu1.account.id)).toBe(true);
    expect(await login.held(pu2.account.id)).toBe(false);
    await login.clear(pu1.account.id);
    expect(await login.held(pu1.account.id)).toBe(false);
    const read = await m.send('get', `${STAFF}/${pu1.account.id}`, { cookie, ip: IPC });
    expect((read.body as { loginLock: unknown }).loginLock).toStrictEqual({
      lockedSeconds: 0,
      failures: 0,
    });
    // The pair delay of IPA, the account lock and the second-factor lock are gone.
    const again = await w.step1(m, pu1, { ip: IPA });
    expect(again.res.status).toBe(200);
    expect(again.res.body).toStrictEqual({ next: 'totp' });
    // The marks went too: the next lock writes its audit row.
    const rows = (await w.auditEvents('staff.login_locked')).length;
    w.at(80);
    for (let n = 0; n < 5; n += 1) {
      expectError(await step1Of(m, pu1.account.email, Q2, IPB), 401, 'unauthorized');
    }
    expect(await w.auditEvents('staff.login_locked')).toHaveLength(rows + 1);
  });
});
