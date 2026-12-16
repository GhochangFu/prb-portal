// The staff change of password and the login limit (R1-46): a wrong current password counts on
// the counters of step 1, with the IP address of the request.
import type { StaffPasswordHasher } from '@prb/staff';
import { createTelemetryMemory, startTelemetry } from '@prb/telemetry';
import { describe, expect, it } from 'vitest';
import { recordingHasher } from './login-lock-staff-world.js';
import {
  IPA,
  IPB,
  Q4,
  Q9,
  eventsOf,
  expectError,
  useStaffWorld,
  withBlockedAudit,
} from './staff-world.js';

const world = useStaffWorld();

const PASSWORD_ROUTE = '/admin/v1/me/password';

describe('the staff change of password with the login limit', () => {
  it('TC-R1-46-43 the staff change of password uses the counters of step 1', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const calls = { hash: 0, verify: [] as string[] };
    const m = await w.m({ hasher: recordingHasher(calls) });
    const dummy = m.runtime().hasher.dummyHash;
    const cookie = await w.login(m, pu1, { ip: IPA });
    const change = (currentPassword: string) =>
      m.send('put', PASSWORD_ROUTE, {
        cookie,
        ip: IPA,
        body: { currentPassword, newPassword: Q9 },
      });
    let last;
    for (let n = 0; n < 5; n += 1) {
      last = await change(`${Q4}x`);
      expectError(last, 422, 'current_password_wrong');
    }
    if (last === undefined) throw new Error('no answer');
    const locked = await w.auditEvents('staff.login_locked');
    expect(locked).toHaveLength(1);
    expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    expect(locked[0]?.request_id).toBe(last.headers['x-request-id']);
    const lines = eventsOf(m, 'staff_login_locked');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: pu1.account.id,
      scope: 'account_ip',
      seconds: 60,
    });
    expect(lines[0]).not.toHaveProperty('ip');

    calls.verify.length = 0;
    const refused = await change(Q4);
    expectError(refused, 429, 'too_many_requests');
    expect(refused.headers['retry-after']).toBe('60');
    expect(calls.verify).toEqual([dummy]);
    const refusedLines = eventsOf(m, 'staff_login_refused');
    expect(refusedLines).toHaveLength(1);
    expect(refusedLines[0]).toMatchObject({ accountId: pu1.account.id });
    expect(refusedLines[0]).not.toHaveProperty('ip');

    const step1 = (await w.step1(m, pu1, { ip: IPA })).res;
    expectError(step1, 429, 'too_many_requests');
    expect(step1.headers['retry-after']).toBe('60');
    const other = (await w.step1(m, pu1, { ip: IPB })).res;
    expect(other.status).toBe(200);
    expect(other.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-46-43 (error) a take that sets the delay and then fails in the verify still records the lock', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(
      { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
      { serviceName: 'prb-api-admin', exporter: 'memory', memory },
    );
    try {
      // The verify fails while fail.on is true (after the login).
      const fail = { on: false };
      const m = await w.m({
        telemetry,
        hasher: (inner: StaffPasswordHasher): StaffPasswordHasher => ({
          ...inner,
          hash: (password) => inner.hash(password),
          verify: (stored, password) =>
            fail.on ? Promise.reject(new Error('verify_failed')) : inner.verify(stored, password),
          needsRehash: (stored) => inner.needsRehash(stored),
        }),
      });
      const cookie = await w.login(m, pu1, { ip: IPA });
      const change = (currentPassword: string) =>
        m.send('put', PASSWORD_ROUTE, {
          cookie,
          ip: IPA,
          body: { currentPassword, newPassword: Q9 },
        });
      for (let n = 0; n < 4; n += 1) {
        expectError(await change(`${Q4}x`), 422, 'current_password_wrong');
      }
      fail.on = true;
      const fifth = await change(`${Q4}x`);
      expectError(fifth, 500, 'internal_error');
      fail.on = false;

      // The 5th take set the delay: 1 audit event, 1 log line and 1 count, after the error.
      const locked = await w.auditEvents('staff.login_locked');
      expect(locked).toHaveLength(1);
      expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
      expect(locked[0]?.request_id).toBe(fifth.headers['x-request-id']);
      const lines = eventsOf(m, 'staff_login_locked');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        accountId: pu1.account.id,
        scope: 'account_ip',
        seconds: 60,
      });
      expect(lines[0]).not.toHaveProperty('ip');
      const locks = (await memory.points()).filter(
        (point) => point.service === 'prb-api-admin' && point.metric === 'prb.login.locks',
      );
      expect(locks.map(({ attributes, sum }) => ({ attributes, sum }))).toEqual([
        { attributes: { group: 'staff', scope: 'account_ip' }, sum: 1 },
      ]);
      // The delay is there.
      const refused = await change(Q4);
      expectError(refused, 429, 'too_many_requests');
      expect(refused.headers['retry-after']).toBe('60');
    } finally {
      await telemetry.shutdown();
    }
  });

  it('TC-R1-46-43 (audit error) a failed write of staff.password_change_failed still records the lock', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, pu1, { ip: IPA });
    const change = (currentPassword: string) =>
      m.send('put', PASSWORD_ROUTE, {
        cookie,
        ip: IPA,
        body: { currentPassword, newPassword: Q9 },
      });
    for (let n = 0; n < 4; n += 1) {
      expectError(await change(`${Q4}x`), 422, 'current_password_wrong');
    }
    // The 5th take sets the delay; the audit write of the wrong current password fails.
    const fifth = await withBlockedAudit(w, 'staff.password_change_failed', () => change(`${Q4}x`));
    expectError(fifth, 500, 'internal_error');
    const locked = await w.auditEvents('staff.login_locked');
    expect(locked).toHaveLength(1);
    expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    expect(eventsOf(m, 'staff_login_locked')).toHaveLength(1);
  });

  it('TC-R1-46-73 (staff change of password) a 2nd lock of the change in the window writes its log line and no audit row', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, pu1, { ip: IPA });
    const change = (currentPassword: string) =>
      m.send('put', PASSWORD_ROUTE, {
        cookie,
        ip: IPA,
        body: { currentPassword, newPassword: Q9 },
      });
    for (let n = 0; n < 5; n += 1) {
      expectError(await change(`${Q4}x`), 422, 'current_password_wrong');
    }
    w.at(60);
    expectError(await change(`${Q4}x`), 422, 'current_password_wrong');
    expect(eventsOf(m, 'staff_login_locked').map((line) => line.seconds)).toEqual([60, 120]);
    const rows = await w.auditEvents('staff.login_locked');
    expect(rows.map((row) => row.new_value)).toStrictEqual([{ scope: 'account_ip', seconds: 60 }]);
  });
});
