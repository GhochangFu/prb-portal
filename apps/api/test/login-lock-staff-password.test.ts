// The staff change of password and the login limit (R1-46): a wrong current password counts on
// the counters of step 1, with the IP address of the request.
import { describe, expect, it } from 'vitest';
import { recordingHasher } from './login-lock-staff-world.js';
import { IPA, IPB, Q4, Q9, eventsOf, expectError, useStaffWorld } from './staff-world.js';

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
});
