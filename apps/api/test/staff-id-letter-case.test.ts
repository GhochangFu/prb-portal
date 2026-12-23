// The account ID of a path in capital letters (R1-112). ParseUUIDPipe accepts capital letters and
// PostgreSQL finds the row in any letter case, so each check, Redis key, audit value and log line
// of the staff management must work with the stored form (small letters). A super admin never
// changes the own account, in any letter form of the ID.
import { describe, expect, it } from 'vitest';
import { IPC, ipn, step1Of } from './login-lock-staff-world.js';
import { jar, lockStaff, staffSignIn, step1On } from './login-trust-staff-world.js';
import {
  D1,
  IPA,
  IPB,
  ME,
  Q2,
  STAFF,
  eventsOf,
  expectError,
  grantRows,
  staffRow,
  staffRows,
  staffSessionKeys,
  useStaffWorld,
  type ApiApp,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

// The ID in capital letters. It must differ from the stored form, else the test shows nothing.
function capitals(id: string): string {
  const text = id.toUpperCase();
  expect(text).not.toBe(id);
  return text;
}

// The ID with only its first letter as a capital letter.
function firstCapital(id: string): string {
  const text = id.replace(/[a-f]/, (letter) => letter.toUpperCase());
  expect(text).not.toBe(id);
  return text;
}

// The object IDs of the audit events with the action.
async function objectIds(w: StaffWorld, action: string): Promise<unknown[]> {
  return (await w.auditEvents(action)).map((event) => event.object_id);
}

// 3 wrong passwords of the account: 3 counts of the login limit.
async function threeFailures(m: ApiApp, email: string): Promise<void> {
  for (let n = 1; n <= 3; n += 1) {
    expectError(await step1Of(m, email, Q2, ipn(n)), 401, 'unauthorized');
  }
}

type Change = [
  testCase: string,
  name: string,
  method: 'post' | 'put',
  path: string,
  body: Record<string, unknown>,
];

const CHANGES: Change[] = [
  ['TC-R1-112-01', 'disable', 'post', 'disable', { reason: 'x' }],
  ['TC-R1-112-02', 'enable', 'post', 'enable', { reason: 'x' }],
  ['TC-R1-112-03', 'role', 'put', 'role', { role: 'prb_admin', reason: 'x' }],
  ['TC-R1-112-04', 'totp-reset', 'post', 'totp-reset', { reason: 'x' }],
  ['TC-R1-112-05', 'login-unlock', 'post', 'login-unlock', { reason: 'x' }],
];

describe('the own account with the ID in capital letters', () => {
  for (const [testCase, name, method, path, body] of CHANGES) {
    it(`${testCase} ${name}: 409 self_change_refused and no change`, async () => {
      const w = world();
      const sa1 = await w.seed('SA1');
      // A second super admin: last_super_admin does not hide the missing check.
      await w.seed('SA2');
      const m = await w.m();
      const cookie = await w.login(m, sa1, { ip: IPC });
      // A count of the login limit: no_change does not hide the missing check of the unlock.
      await threeFailures(m, sa1.account.email);
      const counts = await w.auditCounts();
      const rows = await staffRows(w);
      const sessions = await staffSessionKeys(w);

      for (const id of [capitals(sa1.account.id), firstCapital(sa1.account.id)]) {
        const res = await m.send(method, `${STAFF}/${id}/${path}`, { cookie, body, ip: IPC });
        expectError(res, 409, 'self_change_refused');
      }

      expect(await w.auditCounts()).toEqual(counts);
      expect(await staffRows(w)).toEqual(rows);
      expect(await staffSessionKeys(w)).toEqual(sessions);
      expect((await m.runtime().loginLimit.state(`account:${sa1.account.id}`)).failures).toBe(3);
      expect((await m.send('get', ME, { cookie, ip: IPC })).status).toBe(200);
    });
  }
});

describe('another account with the ID in capital letters', () => {
  it('TC-R1-112-06 a disable ends each session, and an enable does not give them back', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const old = await w.login(m, pu1, { ip: IPA });
    const cookie = await w.login(m, sa1, { ip: IPB });
    expect(await staffSessionKeys(w)).toHaveLength(2);
    const path = `${STAFF}/${capitals(pu1.account.id)}`;

    const disable = await m.send('post', `${path}/disable`, { cookie, body: { reason: 'Left' } });
    expect(disable.status).toBe(200);
    expect(await staffSessionKeys(w)).toHaveLength(1);
    const enable = await m.send('post', `${path}/enable`, { cookie, body: { reason: 'Back' } });
    expect(enable.status).toBe(200);
    expectError(await m.send('get', ME, { cookie: old }), 401, 'unauthorized');

    expect(await objectIds(w, 'staff.disable')).toEqual([pu1.account.id]);
    expect(await objectIds(w, 'staff.enable')).toEqual([pu1.account.id]);
  });

  it('TC-R1-112-07 a role change to vle_operator ends each session', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const m = await w.m();
    await w.login(m, pa1, { ip: IPA });
    const cookie = await w.login(m, sa1, { ip: IPB });

    const res = await m.send('put', `${STAFF}/${capitals(pa1.account.id)}/role`, {
      cookie,
      body: { role: 'vle_operator', reason: 'New duty' },
    });
    expect(res.status).toBe(200);
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expect(await objectIds(w, 'staff.role_change')).toEqual([pa1.account.id]);
  });

  it('TC-R1-112-08 a 2FA reset ends the sessions, the trusted devices, the TOTP step and the login lock', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const device = jar();
    await staffSignIn(m, w, device, pu1, IPA);
    const steps = await w.keys('staff:totp:step:*');
    expect(steps).toHaveLength(1);
    const cookie = await w.login(m, sa1, { ip: IPC });
    await lockStaff(m, w, pu1.account.email);
    // The trusted device passes the lock before the reset. Its step 1 clears the counts: lock again.
    w.at(1);
    expect((await step1On(m, device, pu1.account.email, pu1.password, IPA)).status).toBe(200);
    await lockStaff(m, w, pu1.account.email, { first: 21, at: 2 });

    w.at(3);
    const res = await m.send('post', `${STAFF}/${capitals(pu1.account.id)}/totp-reset`, {
      cookie,
      body: { reason: 'Lost phone' },
      ip: IPC,
    });
    expect(res.status).toBe(204);
    expect((await staffRow(w, pu1.account.id))?.totp_enabled_at).toBeNull();
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expect(await w.keys('staff:totp:step:*')).not.toContain(steps[0]);
    expect(await m.runtime().loginLimit.state(`account:${pu1.account.id}`)).toEqual({
      lockedSeconds: 0,
      failures: 0,
    });
    // A new lock: the old trusted device does not pass it.
    await lockStaff(m, w, pu1.account.email, { first: 41, at: 4 });
    w.at(5);
    expect((await step1On(m, device, pu1.account.email, pu1.password, IPA)).status).not.toBe(200);

    expect(await objectIds(w, 'staff.totp_reset')).toEqual([pu1.account.id]);
    expect(await objectIds(w, 'staff.login_unlock')).toEqual([pu1.account.id]);
    expect(eventsOf(m, 'staff_login_trust_revoked').map((line) => line.targetId)).toEqual([
      pu1.account.id,
    ]);
  });

  it('TC-R1-112-09 a login unlock clears the lock, and the detail shows the lock', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPC });
    await threeFailures(m, pu1.account.email);
    const path = `${STAFF}/${capitals(pu1.account.id)}`;

    const detail = await m.send('get', path, { cookie, ip: IPC });
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ id: pu1.account.id, loginLock: { failures: 3 } });
    const res = await m.send('post', `${path}/login-unlock`, {
      cookie,
      body: { reason: 'Ticket 5521' },
      ip: IPC,
    });
    expect(res.status).toBe(204);
    expect((await m.runtime().loginLimit.state(`account:${pu1.account.id}`)).failures).toBe(0);

    expect(await objectIds(w, 'staff.read')).toEqual([pu1.account.id]);
    expect(await objectIds(w, 'staff.login_unlock')).toEqual([pu1.account.id]);
    expect(eventsOf(m, 'staff_login_unlock').map((line) => line.targetId)).toEqual([
      pu1.account.id,
    ]);
  });

  it('TC-R1-112-10 a grant and its revoke work, and the audit events have the stored ID', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const path = `${STAFF}/${capitals(pu2.account.id)}/permissions`;

    const grant = await m.send('post', path, {
      cookie,
      body: { code: 'helpdesk.search', driveCode: D1, reason: 'Duty' },
    });
    expect(grant.status).toBe(201);
    const { grantId } = grant.body as { grantId: string };
    const revoke = await m.send('delete', `${path}/${capitals(grantId)}`, {
      cookie,
      body: { reason: 'End of duty' },
    });
    expect(revoke.status).toBe(204);
    const row = (await grantRows(w, pu2.account.id)).find((one) => one.id === grantId);
    expect(row?.revoked_at).toBeInstanceOf(Date);

    expect(await objectIds(w, 'staff.permission_grant')).toEqual([pu2.account.id]);
    const events = await w.auditEvents('staff.permission_revoke');
    expect(events.map((event) => event.object_id)).toEqual([pu2.account.id]);
    expect(events[0]?.old_value).toMatchObject({ grantId });
  });
});
