// The revocation of the staff trusted devices (R1-70): the own password change and the 2FA reset by
// a super admin end all trusts of the account, and the device of the change gets a new trust. The
// break-glass command ends the trusts of the super admin with the keys of the API. The check of the
// current password of the change honours the trust (rule B8).
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { createStaffLoginUnlock, createStaffTrustRevoke, resetSuperAdminTotp } from '@prb/staff';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { STAFF_TRUST_COOKIE } from '../src/common/login-trust/trust-cookie.js';
import { IPC } from './login-lock-staff-world.js';
import {
  STAFF_TRUST_SET_COOKIE,
  jar,
  lockStaff,
  staffSendOn,
  staffSignIn,
  staffTrustOf,
  step1On,
  type Jar,
} from './login-trust-staff-world.js';
import {
  IPA,
  IPB,
  Q1,
  Q4,
  Q9,
  SESSION_SET_COOKIE,
  STAFF,
  STAFF_COOKIE,
  eventsOf,
  expectError,
  expectNoSecret,
  setCookiesOf,
  staffRow,
  useStaffWorld,
  type ApiApp,
  type Row,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();
const PASSWORD = '/admin/v1/me/password';

// 429 too_many_requests with the Retry-After.
function expectRefused(res: request.Response, retryAfter: number): void {
  expectError(res, 429, 'too_many_requests');
  expect(res.headers['retry-after']).toBe(String(retryAfter));
}

// The Given of TC-R1-70-45: SA1 logged in on D3 from IPC; PU1 with TU1 and a session on D1, and a
// second trust on D2. The sign-ins are at T0-600 and T0-570: the sessions are in their idle time
// at T0, and each sign-in of PU1 has its own TOTP step.
async function given(): Promise<{
  w: StaffWorld;
  m: ApiApp;
  sa1: Seeded;
  pu1: Seeded;
  d1: Jar;
  d2: Jar;
  d3: Jar;
  tu1: string;
}> {
  const w = world();
  const sa1 = await w.seed('SA1');
  const pu1 = await w.seed('PU1');
  const m = await w.m();
  const d1 = jar();
  const d2 = jar();
  const d3 = jar();
  await staffSignIn(m, w, d3, sa1, IPC, -600);
  const tu1 = await staffSignIn(m, w, d1, pu1, IPA, -600);
  await staffSignIn(m, w, d2, pu1, IPB, -570);
  return { w, m, sa1, pu1, d1, d2, d3, tu1 };
}

// The audit rows of an action, with no trust data.
async function rowsOf(w: StaffWorld, action: string): Promise<Row[]> {
  const rows = await w.auditEvents(action);
  expect(JSON.stringify(rows)).not.toContain('trust');
  return rows;
}

// Makes the calls number `failing` (from 1) of revokeAll of the store fail with a Redis error; the
// other calls run the real script. Gives the number of calls so far.
function revokeFailsAt(
  store: { revokeAll(accountId: string): Promise<void> },
  ...failing: number[]
): () => number {
  const real = store.revokeAll.bind(store);
  let calls = 0;
  vi.spyOn(store, 'revokeAll').mockImplementation(async (accountId: string) => {
    calls += 1;
    if (failing.includes(calls)) throw new Error('redis down');
    await real(accountId);
  });
  return () => calls;
}

// The break-glass reset of SA1 with the keys of the API (the settings of the command).
function breakGlass(
  w: StaffWorld,
  m: ApiApp,
  db: Parameters<typeof resetSuperAdminTotp>[0],
  email: string,
  trust: ReturnType<typeof createStaffTrustRevoke>,
): ReturnType<typeof resetSuperAdminTotp> {
  const { config } = m.runtime();
  return resetSuperAdminTotp(db, {
    email,
    now: w.now(),
    login: createStaffLoginUnlock(
      w.redis,
      {
        hmacKey: config.sessionHmacKey,
        windowSeconds: config.loginFailureWindowSeconds,
        lockSeconds: config.loginLockSeconds,
        accountLockSeconds: config.loginAccountLockSeconds,
      },
      () => w.now(),
    ),
    trust,
  });
}

function trustRevokeOf(w: StaffWorld): ReturnType<typeof createStaffTrustRevoke> {
  return createStaffTrustRevoke(w.redis, {
    hmacKey: w.env.STAFF_SESSION_HMAC_KEY ?? '',
    trustSeconds: 2592000,
  });
}

describe('the revocation of the staff trusted devices', () => {
  it('TC-R1-70-45 (a) the staff password change revokes all trusts and gives the device a new trust', async () => {
    const { w, m, pu1, d1, d2, tu1 } = await given();
    w.at(-10);
    const res = await staffSendOn(m, d1, 'put', PASSWORD, {
      body: { currentPassword: Q4, newPassword: Q9 },
      ip: IPA,
    });
    expect(res.status).toBe(204);
    expect(setCookiesOf(res).filter((text) => SESSION_SET_COOKIE.test(text))).toHaveLength(1);
    expect(setCookiesOf(res).filter((text) => STAFF_TRUST_SET_COOKIE.test(text))).toHaveLength(1);
    const next = staffTrustOf(res);
    expect(next).not.toBe(tu1);

    const events = await rowsOf(w, 'staff.password_change');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      object_type: 'staff_account',
      object_id: pu1.account.id,
    });
    const changes = (await w.auditChanges('staff_account')).filter(
      (one) => (one.new_row as Row | null)?.id === pu1.account.id && one.operation === 'UPDATE',
    );
    expect(changes.length).toBeGreaterThanOrEqual(1);
    expect(changes[changes.length - 1]).toMatchObject({
      old_row: { password_hash: { redacted: true, changed: true } },
      new_row: { password_hash: { redacted: true, changed: true }, password_must_change: false },
    });
    expect(JSON.stringify(changes)).not.toContain('trust');
    const lines = eventsOf(m, 'staff_login_trust_revoked');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ accountId: pu1.account.id, by: 'password_change' });

    await lockStaff(m, w, pu1.account.email);
    w.at(1);
    expectRefused(await step1On(m, d2, pu1.account.email, Q9, IPB), 59);
    const passed = await step1On(m, d1, pu1.account.email, Q9, IPA);
    expect(passed.status).toBe(200);
    expect(passed.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-70-45 (b) the 2FA reset by a super admin revokes all trusts of the account', async () => {
    const { w, m, sa1, pu1, d1, d2, d3 } = await given();
    w.at(-10);
    const res = await staffSendOn(m, d3, 'post', `${STAFF}/${pu1.account.id}/totp-reset`, {
      body: { reason: 'Phone lost, ticket 4411' },
      ip: IPC,
    });
    expect(res.status).toBe(204);
    const events = await rowsOf(w, 'staff.totp_reset');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_id: sa1.account.id,
      object_id: pu1.account.id,
      reason: 'Phone lost, ticket 4411',
    });
    expect(await w.auditEvents('staff.login_unlock')).toEqual([]);
    expect(JSON.stringify(await w.auditChanges())).not.toContain('trust');
    const lines = eventsOf(m, 'staff_login_trust_revoked');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: sa1.account.id,
      targetId: pu1.account.id,
      by: 'totp_reset',
    });

    await lockStaff(m, w, pu1.account.email);
    w.at(1);
    expectRefused(await step1On(m, d1, pu1.account.email, Q4, IPA), 59);
    expectRefused(await step1On(m, d2, pu1.account.email, Q4, IPB), 59);
  });

  it('TC-R1-70-45 (c) a refused 2FA reset revokes nothing', async () => {
    const { w, m, pu1, d1 } = await given();
    const pa1 = await w.seed('PA1');
    w.at(-300);
    const cookie = await w.login(m, pa1, { ip: IPC });
    w.at(-10);
    expectError(
      await m.send('post', `${STAFF}/${pu1.account.id}/totp-reset`, {
        body: { reason: 'Phone lost, ticket 4411' },
        cookie,
        ip: IPC,
      }),
      403,
      'forbidden',
    );
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);
    await lockStaff(m, w, pu1.account.email);
    w.at(1);
    const passed = await step1On(m, d1, pu1.account.email, Q4, IPA);
    expect(passed.status).toBe(200);
    expect(passed.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-70-45 (d) a revoke error after the 2FA reset gives 500, and a retry gives 409 no_change and revokes', async () => {
    const { w, m, pu1, d1, d2, d3 } = await given();
    w.at(-10);
    const calls = revokeFailsAt(m.runtime().loginTrust, 1);
    const url = `${STAFF}/${pu1.account.id}/totp-reset`;
    const body = { reason: 'Phone lost, ticket 4411' };
    expectError(await staffSendOn(m, d3, 'post', url, { body, ip: IPC }), 500, 'internal_error');
    expect(calls()).toBe(1);
    expect(await rowsOf(w, 'staff.totp_reset')).toHaveLength(1);
    const row = await staffRow(w, pu1.account.id);
    expect(row?.totp_secret_enc).toBeNull();
    expect(row?.totp_enabled_at).toBeNull();
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);

    // The retry finds no 2FA: 409 no_change, and the trusts end (a repair, no new audit event).
    w.at(-5);
    expectError(await staffSendOn(m, d3, 'post', url, { body, ip: IPC }), 409, 'no_change');
    expect(calls()).toBe(2);
    expect(await rowsOf(w, 'staff.totp_reset')).toHaveLength(1);
    const lines = eventsOf(m, 'staff_login_trust_revoked');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ targetId: pu1.account.id, by: 'totp_reset' });
    await lockStaff(m, w, pu1.account.email);
    w.at(1);
    expectRefused(await step1On(m, d1, pu1.account.email, Q4, IPA), 59);
    expectRefused(await step1On(m, d2, pu1.account.email, Q4, IPB), 59);
  });

  it('TC-R1-70-45 (e) a revoke error at the repair of a 409 no_change gives 500, and the next retry revokes', async () => {
    const { w, m, pu1, d1, d2, d3 } = await given();
    w.at(-10);
    const calls = revokeFailsAt(m.runtime().loginTrust, 1, 2);
    const url = `${STAFF}/${pu1.account.id}/totp-reset`;
    const body = { reason: 'Phone lost, ticket 4411' };
    expectError(await staffSendOn(m, d3, 'post', url, { body, ip: IPC }), 500, 'internal_error');
    w.at(-8);
    expectError(await staffSendOn(m, d3, 'post', url, { body, ip: IPC }), 500, 'internal_error');
    expect(calls()).toBe(2);
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);
    w.at(-5);
    expectError(await staffSendOn(m, d3, 'post', url, { body, ip: IPC }), 409, 'no_change');
    expect(calls()).toBe(3);
    expect(await rowsOf(w, 'staff.totp_reset')).toHaveLength(1);
    expect(eventsOf(m, 'staff_login_trust_revoked')).toHaveLength(1);
    await lockStaff(m, w, pu1.account.email);
    w.at(1);
    expectRefused(await step1On(m, d1, pu1.account.email, Q4, IPA), 59);
    expectRefused(await step1On(m, d2, pu1.account.email, Q4, IPB), 59);
  });

  it('TC-R1-70-45 (f) a failed rotation and a failed revoke of the staff password change: both log lines, 500 and a cleared cookie', async () => {
    const { w, m, pu1, d1 } = await given();
    const hash = (await staffRow(w, pu1.account.id))?.password_hash;
    w.at(-10);
    const { sessions, loginTrust } = m.runtime();
    vi.spyOn(sessions, 'rotate').mockRejectedValueOnce(new Error('rotation down'));
    vi.spyOn(loginTrust, 'revokeAll').mockRejectedValueOnce(new Error('redis down'));
    const res = await staffSendOn(m, d1, 'put', PASSWORD, {
      body: { currentPassword: Q4, newPassword: Q9 },
      ip: IPA,
    });
    expectError(res, 500, 'internal_error');
    expect(setCookiesOf(res)).toEqual([
      `${STAFF_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    ]);
    expect((await staffRow(w, pu1.account.id))?.password_hash).not.toBe(hash);
    const lines = eventsOf(m, 'staff_password_change_error');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ accountId: pu1.account.id, errorName: 'Error' });
    expect(lines[0]).not.toHaveProperty('changeCommitted');
    expect(lines[1]).toMatchObject({ accountId: pu1.account.id, changeCommitted: true });
    expect(eventsOf(m, 'staff_login_trust_revoked')).toEqual([]);
    expectNoSecret(m.logs.text, [Q4, Q9]);
  });

  it('TC-R1-70-47 (api) the break-glass command ends the trusts of the super admin with the keys of the API', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const d1 = jar();
    const d2 = jar();
    await staffSignIn(m, w, d1, sa1, IPA, -3600);
    await staffSignIn(m, w, d2, sa1, IPB, -3500);
    w.at(-10);
    const before = await w.auditCounts();
    const { config } = m.runtime();
    const db = openDatabase<unknown>(parseConnectionUrl(w.pg.migratorUrl), 1);
    try {
      const result = await resetSuperAdminTotp(db, {
        email: sa1.account.email,
        now: w.now(),
        login: createStaffLoginUnlock(
          w.redis,
          {
            hmacKey: config.sessionHmacKey,
            windowSeconds: config.loginFailureWindowSeconds,
            lockSeconds: config.loginLockSeconds,
            accountLockSeconds: config.loginAccountLockSeconds,
          },
          () => w.now(),
        ),
        trust: createStaffTrustRevoke(w.redis, {
          hmacKey: w.env.STAFF_SESSION_HMAC_KEY ?? '',
          trustSeconds: 2592000,
        }),
      });
      expect(result).toEqual({
        id: sa1.account.id,
        totpReset: true,
        loginUnlock: false,
        trustRevoked: true,
      });
    } finally {
      await db.destroy();
    }
    const rows = (await w.auditEvents()).slice(before.event);
    expect(rows.map((row) => row.action)).toEqual(['staff.totp_reset_cli']);
    expect(rows[0]).toMatchObject({ actor_id: null, actor_role: 'system', new_value: null });
    expect(JSON.stringify([rows, await w.auditChanges()])).not.toContain('trust');

    await lockStaff(m, w, sa1.account.email);
    w.at(1);
    expectRefused(await step1On(m, d1, sa1.account.email, Q1, IPA), 59);
    w.at(61);
    const after = await step1On(m, d1, sa1.account.email, Q1, IPA);
    expect(after.status).toBe(200);
    expect(after.body).toStrictEqual({ next: 'enrol' });
  });

  it('TC-R1-70-47 (d) (api) a revoke error after the break-glass reset fails the command, and a retry gives no_change and revokes', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const d1 = jar();
    await staffSignIn(m, w, d1, sa1, IPA, -3600);
    w.at(-10);
    const trust = trustRevokeOf(w);
    const calls = revokeFailsAt(trust, 1);
    const db = openDatabase<unknown>(parseConnectionUrl(w.pg.migratorUrl), 1);
    try {
      await expect(breakGlass(w, m, db, sa1.account.email, trust)).rejects.toThrow('redis down');
      expect(calls()).toBe(1);
      expect(await w.auditEvents('staff.totp_reset_cli')).toHaveLength(1);
      expect((await staffRow(w, sa1.account.id))?.totp_enabled_at).toBeNull();
      await expect(breakGlass(w, m, db, sa1.account.email, trust)).rejects.toMatchObject({
        code: 'no_change',
      });
      expect(calls()).toBe(2);
    } finally {
      await db.destroy();
    }
    expect(await w.auditEvents('staff.totp_reset_cli')).toHaveLength(1);
    await lockStaff(m, w, sa1.account.email);
    w.at(1);
    expectRefused(await step1On(m, d1, sa1.account.email, Q1, IPA), 59);
  });

  it('TC-R1-70-47 (e) (api) a refused break-glass reset of another role ends no trust', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const d1 = jar();
    await staffSignIn(m, w, d1, pu1, IPA, -600);
    w.at(-10);
    const before = await w.auditCounts();
    const trust = trustRevokeOf(w);
    const calls = revokeFailsAt(trust);
    const db = openDatabase<unknown>(parseConnectionUrl(w.pg.migratorUrl), 1);
    try {
      await expect(breakGlass(w, m, db, pu1.account.email, trust)).rejects.toMatchObject({
        code: 'not_super_admin',
      });
    } finally {
      await db.destroy();
    }
    expect(calls()).toBe(0);
    expect(await w.auditCounts()).toEqual(before);
    await lockStaff(m, w, pu1.account.email);
    w.at(1);
    const passed = await step1On(m, d1, pu1.account.email, Q4, IPA);
    expect(passed.status).toBe(200);
    expect(passed.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-70-48 (a) the current-password check of the staff password change honours the trust', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const d1 = jar();
    const tu1 = await staffSignIn(m, w, d1, pu1, IPA, -600);
    w.at(-570);
    const session = (await w.login(m, pu1, { ip: IPB })).slice(`${STAFF_COOKIE}=`.length);
    const d2 = jar({ [STAFF_COOKIE]: session });
    expect(d2.staffTrust()).toBeUndefined();
    expect(d1.staffTrust()).toBeDefined();
    await lockStaff(m, w, pu1.account.email);
    const hash = (await staffRow(w, pu1.account.id))?.password_hash;
    w.at(1);
    const refused = await staffSendOn(m, d2, 'put', PASSWORD, {
      body: { currentPassword: Q4, newPassword: Q9 },
      ip: IPB,
    });
    expectRefused(refused, 59);
    expect((await staffRow(w, pu1.account.id))?.password_hash).toBe(hash);
    const changed = await staffSendOn(m, d1, 'put', PASSWORD, {
      body: { currentPassword: Q4, newPassword: Q9 },
      ip: IPA,
    });
    expect(changed.status).toBe(204);
    expect((await staffRow(w, pu1.account.id))?.password_hash).not.toBe(hash);
    // The 204 sets a new trust cookie on D1, not TU1.
    expect(setCookiesOf(changed).filter((text) => STAFF_TRUST_SET_COOKIE.test(text))).toHaveLength(
      1,
    );
    expect(staffTrustOf(changed)).not.toBe(tu1);
    expect(d1.get(STAFF_TRUST_COOKIE)).toBeDefined();
  });
});
