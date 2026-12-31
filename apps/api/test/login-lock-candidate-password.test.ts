// The login limit of the candidates (R1-46) in the change of password and in the password reset:
// the change uses the counters of the login with the IP address of the request, and the reset
// clears each counter of the account and writes account.login_unlock when a lock was there.
import { createTelemetryMemory, startTelemetry } from '@prb/telemetry';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { PasswordHasher } from '../src/account/account.runtime.js';
import {
  P1,
  P2,
  P3,
  TELEMETRY_OFF,
  eventsOf,
  expectError,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { PASSWORD, RESET_COMPLETE } from './account-flows.js';
import {
  IPA,
  IPB,
  IPC,
  candidateKeys,
  dummyOf,
  expectRefused,
  loginFrom,
  recordingHasher,
  wrongLogin,
} from './login-lock-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };

function change(
  app: ApiApp,
  cookie: string,
  body: { currentPassword: string; newPassword: string },
  ip: string,
): Promise<request.Response> {
  return app.send('put', PASSWORD, { body, cookie, ip });
}

// The stored password hash of the account.
async function storedHash(w: AccountWorld, id: string): Promise<string> {
  return w.central(async (c) => {
    const result = await c.query<{ password_hash: string }>(
      'select password_hash from public.candidate_account where id = $1',
      [id],
    );
    const hash = result.rows[0]?.password_hash;
    if (hash === undefined) throw new Error('no account');
    return hash;
  });
}

// The password reset of A1 to the new password: a token of the OTP service of the world, then the
// complete from IPC.
async function resetA1(w: AccountWorld, app: ApiApp, newPassword: string): Promise<void> {
  const token = await w.tok('password_reset', 'sms', '9876500001', { direct: true });
  const res = await app.send('post', RESET_COMPLETE, {
    body: { login: '9876500001', dateOfBirth: '2003-08-14', verificationToken: token, newPassword },
    ip: IPC,
  });
  expect(res.status).toBe(204);
}

describe('the login limit of the candidates: change of password and password reset', () => {
  it('TC-R1-46-29 the change of password uses the counters of the login with the IP address of the request', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const calls = { hash: 0, verify: [] as string[] };
    const c = await w.c({ hasher: recordingHasher(calls) });
    const k1 = await w.login(c, '9876500001', P1, IPA);
    const original = await storedHash(w, a1.id);

    for (let i = 0; i < 4; i += 1) {
      const res = await change(c, k1, { currentPassword: P2, newPassword: P3 }, IPA);
      expectError(res, 422, 'current_password_wrong');
    }
    expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    calls.verify.length = 0;
    const refused = await change(c, k1, { currentPassword: P1, newPassword: P3 }, IPA);
    expectRefused(refused, 60);
    expect(calls.verify).toEqual([dummyOf(c)]);
    expect(await storedHash(w, a1.id)).toBe(original);

    const k2 = await w.login(c, '9876500001', P1, IPB);
    const done = await change(c, k2, { currentPassword: P1, newPassword: P3 }, IPB);
    expect(done.status).toBe(204);
    expect(await w.auditEvents('account.login_locked')).toHaveLength(1);
  });

  it('TC-R1-46-29 (lock by the change) the 5th wrong current password writes 1 account.login_locked row', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1, IPA);
    let fifth: request.Response | undefined;
    for (let i = 0; i < 5; i += 1) {
      fifth = await change(c, k1, { currentPassword: P2, newPassword: P3 }, IPA);
      expectError(fifth, 422, 'current_password_wrong');
    }
    const rows = await w.auditEvents('account.login_locked');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_role: 'candidate',
      actor_id: a1.id,
      object_id: a1.id,
      new_value: { scope: 'account_ip', seconds: 60 },
      request_id: fifth?.headers['x-request-id'],
    });
  });

  it('TC-R1-46-29 (error) a take that sets the delay and then fails in the verify still records the lock', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-candidate',
      exporter: 'memory',
      memory,
    });
    try {
      // The verify fails while failing is true (after the login).
      const fail = { on: false };
      const c = await w.c({
        telemetry,
        hasher: (inner: PasswordHasher): PasswordHasher => ({
          ...inner,
          hash: (password) => inner.hash(password),
          verify: (stored, password) =>
            fail.on ? Promise.reject(new Error('verify_failed')) : inner.verify(stored, password),
          needsRehash: (stored) => inner.needsRehash(stored),
        }),
      });
      const k1 = await w.login(c, '9876500001', P1, IPA);
      for (let i = 0; i < 4; i += 1) {
        const res = await change(c, k1, { currentPassword: P2, newPassword: P3 }, IPA);
        expectError(res, 422, 'current_password_wrong');
      }
      fail.on = true;
      const fifth = await change(c, k1, { currentPassword: P2, newPassword: P3 }, IPA);
      expectError(fifth, 500, 'internal_error');
      fail.on = false;

      // The 5th take set the delay: 1 row, 1 log line and 1 count, after the error.
      const rows = await w.auditEvents('account.login_locked');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actor_id: a1.id,
        object_id: a1.id,
        new_value: { scope: 'account_ip', seconds: 60 },
        request_id: fifth.headers['x-request-id'],
      });
      const lines = eventsOf(c, 'login_locked');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ accountId: a1.id, scope: 'account_ip', seconds: 60 });
      expect(lines[0]).not.toHaveProperty('ip');
      const locks = (await memory.points()).filter(
        (point) => point.service === 'prb-api-candidate' && point.metric === 'prb.login.locks',
      );
      expect(locks.map(({ attributes, sum }) => ({ attributes, sum }))).toEqual([
        { attributes: { group: 'candidate', scope: 'account_ip' }, sum: 1 },
      ]);
      // The delay is there.
      expectRefused(await change(c, k1, { currentPassword: P1, newPassword: P3 }, IPA), 60);
    } finally {
      await telemetry.shutdown();
    }
  });

  it('TC-R1-46-30 a password reset clears each counter and writes account.login_unlock when a lock was there', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const c = await w.c();
    for (let i = 0; i < 5; i += 1) await wrongLogin(c, '9876500001', IPA);
    for (let i = 0; i < 3; i += 1) await wrongLogin(c, '9876500001', IPB);

    w.at(10);
    await resetA1(w, c, P3);

    w.at(11);
    expect((await loginFrom(c, '9876500001', P3, IPA)).status).toBe(200);
    for (let i = 0; i < 4; i += 1) {
      expectError(await wrongLogin(c, '9876500001', IPB), 401, 'unauthorized');
    }
    const keys = candidateKeys(w, `account:${a1.id}`, IPB);
    expect(await w.redis.hget(keys.pair, 'delayedUntil')).toBeNull();
    expect((await loginFrom(c, '9876500001', P3, IPB)).status).toBe(200);

    const rows = await w.auditEvents('account.login_unlock');
    expect(rows).toHaveLength(1);
    const reset = await w.auditEvents('account.password_reset');
    expect(rows[0]).toMatchObject({
      actor_role: 'anonymous',
      actor_id: null,
      object_type: 'candidate_account',
      object_id: a1.id,
      ip: '203.0.113.9',
      new_value: { by: 'password_reset' },
      request_id: reset[0]?.request_id,
    });
  });

  it('TC-R1-46-30 (b) a password reset with no lock clears the count and writes no account.login_unlock', async () => {
    const w = world();
    w.configure(BOT_FREE);
    await w.seedA1();
    const c = await w.c();
    for (let i = 0; i < 3; i += 1) await wrongLogin(c, '9876500001', IPA);

    w.at(10);
    await resetA1(w, c, P3);

    w.at(11);
    for (let i = 0; i < 4; i += 1) {
      expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    }
    expect((await loginFrom(c, '9876500001', P3, IPA)).status).toBe(200);
    expect(await w.auditEvents('account.login_unlock')).toEqual([]);
  });

  it('TC-R1-46-73 (change of password) a 2nd lock of the change in the window writes its log line and no audit row', async () => {
    const w = world();
    w.configure(BOT_FREE);
    await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1, IPA);
    for (let i = 0; i < 5; i += 1) {
      const res = await change(c, k1, { currentPassword: P2, newPassword: P3 }, IPA);
      expectError(res, 422, 'current_password_wrong');
    }
    w.at(60);
    const sixth = await change(c, k1, { currentPassword: P2, newPassword: P3 }, IPA);
    expectError(sixth, 422, 'current_password_wrong');
    expect(eventsOf(c, 'login_locked').map((line) => line.seconds)).toEqual([60, 120]);
    const rows = await w.auditEvents('account.login_locked');
    expect(rows.map((row) => row.new_value)).toEqual([{ scope: 'account_ip', seconds: 60 }]);
  });
});
