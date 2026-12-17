// The revocation of the trusted devices of a candidate (R1-70): the password change revokes all
// trusts of the account and gives the current device a new trust; the password reset revokes all
// trusts and sets no trust cookie; a trust is bound to the stored password hash; no trust of a
// login survives a password change that came after its verify; and the current-password check of
// the password change honours the trust (rule B8).
import { hashPassword } from '@prb/accounts';
import { describe, expect, it, vi } from 'vitest';
import type { PasswordHasher } from '../src/account/account.runtime.js';
import { TRUST_COOKIE } from '../src/common/login-trust/trust-cookie.js';
import { PASSWORD } from './account-flows.js';
import {
  A1,
  ARGON2,
  P1,
  P3,
  SESSION,
  SESSION_COOKIE,
  eventsOf,
  expectError,
  sessionCookiesOf,
  sessionTokenOf,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { IPA, IPB, IPC, expectRefused, runtimeOf } from './login-lock-world.js';
import {
  TRUST_RECORD_KEY,
  jar,
  lock,
  loginOn,
  resetOn,
  sendOn,
  trustOf,
  type Jar,
} from './login-trust-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const A1_LOGIN = '9876500001';
const REDACTED_CHANGED = { redacted: true, changed: true };

async function setUp(options: { hasher?: (inner: PasswordHasher) => PasswordHasher } = {}) {
  const w = world();
  w.configure(BOT_FREE);
  const a1 = await w.seedA1();
  const c = await w.c(options.hasher === undefined ? {} : { hasher: options.hasher });
  return { w, a1, c };
}

// A normal sign-in on the device at w.at(at) (default T0-600: the session is still valid at T0+1,
// with the idle end of 1800 s). Gives the trust value.
async function signIn(
  c: ApiApp,
  w: AccountWorld,
  device: Jar,
  options: { login?: string; password?: string; ip?: string; at?: number } = {},
): Promise<string> {
  w.at(options.at ?? -600);
  const res = await loginOn(
    c,
    device,
    options.login ?? A1_LOGIN,
    options.password ?? P1,
    options.ip ?? IPA,
  );
  expect(res.status).toBe(200);
  const value = trustOf(res);
  if (value === undefined) throw new Error('no trust cookie');
  return value;
}

// The record keys of the candidate trusts in Redis.
async function recordKeys(w: AccountWorld): Promise<string[]> {
  return (await w.keys('login:trust:*')).filter((key) => TRUST_RECORD_KEY.test(key));
}

// The password change on the device from ip.
function changeOn(
  c: ApiApp,
  device: Jar,
  currentPassword: string,
  newPassword: string,
  ip: string,
) {
  return sendOn(c, device, 'put', PASSWORD, { body: { currentPassword, newPassword }, ip });
}

// The stored hash of the account.
async function storedHash(w: AccountWorld, id: string): Promise<unknown> {
  return w.central(async (client) => {
    const result = await client.query<{ password_hash: string }>(
      'select password_hash from candidate_account where id = $1::uuid',
      [id],
    );
    return result.rows[0]?.password_hash;
  });
}

describe('the revocation of the trusted devices of a candidate', () => {
  it('TC-R1-70-30 the password change revokes all trusts and gives the device a new trust', async () => {
    const { w, a1, c } = await setUp();
    const d1 = jar();
    const d2 = jar();
    const ta1 = await signIn(c, w, d1);
    await signIn(c, w, d2, { ip: IPB });
    const seedChanges = (await w.auditChanges('candidate_account')).length;
    const counts = await w.auditCounts();

    w.at(-10);
    const k1 = d1.get(SESSION_COOKIE);
    const done = await changeOn(c, d1, P1, P3, IPA);
    expect(done.status).toBe(204);
    expect(sessionCookiesOf(done)).toHaveLength(1);
    expect(sessionTokenOf(done)).not.toBe(k1);
    const ta1c = trustOf(done);
    if (ta1c === undefined) throw new Error('no new trust');
    expect(ta1c).not.toBe(ta1);

    // The audit rows of the change are the rows of TC-R1-06-75: no trust data, no other action.
    expect(await w.auditCounts()).toEqual({ event: counts.event + 1, change: counts.change + 1 });
    const events = await w.auditEvents('account.password_change');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'account.password_change',
      actor_id: a1.id,
      old_value: null,
      new_value: null,
    });
    const changes = (await w.auditChanges('candidate_account')).slice(seedChanges);
    expect(changes).toHaveLength(1);
    const row = changes[0] as {
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(row.old_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(row.new_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(JSON.stringify([events, changes])).not.toContain('trust');

    const revoked = eventsOf(c, 'login_trust_revoked');
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatchObject({ accountId: a1.id, by: 'password_change' });
    expect(await recordKeys(w)).toHaveLength(1);

    // A lock: only D1 (the new trust) passes it.
    await lock(c, w, A1_LOGIN);
    w.at(1);
    expectRefused(await loginOn(c, d2, A1_LOGIN, P3, IPB), 59);
    expectRefused(await loginOn(c, jar({ [TRUST_COOKIE]: ta1 }), A1_LOGIN, P3, IPC), 59);
    expect((await loginOn(c, d1, A1_LOGIN, P3, IPA)).status).toBe(200);
  });

  it('TC-R1-70-31 the password reset revokes all trusts and sets no trust cookie', async () => {
    const { w, a1, c } = await setUp();
    await w.startW();
    const d1 = jar();
    const d2 = jar();
    await signIn(c, w, d1);
    await signIn(c, w, d2, { ip: IPB });

    w.at(-10);
    const counts = await w.auditCounts();
    const eventsBefore = (await w.auditEvents()).length;
    const answers = await resetOn(c, w, d1, A1_LOGIN, A1.mobile, P3, IPC);
    expect(answers[2]?.status).toBe(204);
    for (const res of answers) {
      for (const text of setCookiesOf(res)) {
        expect(text.startsWith(`${TRUST_COOKIE}=`)).toBe(false);
      }
    }
    const resets = await w.auditEvents('account.password_reset');
    expect(resets).toHaveLength(1);
    expect(JSON.stringify([resets[0]?.old_value, resets[0]?.new_value])).not.toContain('trust');
    const actions = (await w.auditEvents()).slice(eventsBefore).map((event) => event.action);
    expect(actions).toEqual(['account.password_reset']);
    expect(await w.auditCounts()).toEqual({ event: counts.event + 1, change: counts.change + 1 });
    const revoked = eventsOf(c, 'login_trust_revoked');
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatchObject({ accountId: a1.id, by: 'password_reset' });

    await lock(c, w, A1_LOGIN);
    w.at(1);
    expectRefused(await loginOn(c, d1, A1_LOGIN, P3, IPA), 59);
    expectRefused(await loginOn(c, d2, A1_LOGIN, P3, IPB), 59);
    w.at(60);
    const after = await loginOn(c, d1, A1_LOGIN, P3, IPA);
    expect(after.status).toBe(200);
    expect(trustOf(after)).toBeDefined();
  });

  it('TC-R1-70-32 a trust is bound to the stored password hash', async () => {
    const { w, a1, c } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1);
    const h3 = await hashPassword(P3, ARGON2);
    await w.pg.guardOff('prb_central', async (admin) => {
      await admin.query(
        'update public.candidate_account set password_hash = $1 where id = $2::uuid',
        [h3, a1.id],
      );
    });
    await lock(c, w, A1_LOGIN);
    w.at(1);
    expectRefused(await loginOn(c, d1, A1_LOGIN, P3, IPA), 59);
  });

  it('TC-R1-70-32 (run 2) an error of the revocation of the reset gives 500, and the binding ends the trust', async () => {
    const { w, c } = await setUp();
    await w.startW();
    const d1 = jar();
    await signIn(c, w, d1);
    w.at(-10);
    vi.spyOn(runtimeOf(c).loginTrust, 'revokeAll').mockRejectedValueOnce(new Error('boom'));
    const answers = await resetOn(c, w, jar(), A1_LOGIN, A1.mobile, P3, IPC);
    const done = answers[2];
    if (done === undefined) throw new Error('no answer');
    expectError(done, 500, 'internal_error');
    const failed = eventsOf(c, 'password_reset_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ errorName: 'Error', changeCommitted: true });
    // The new password is set.
    w.at(-5);
    expect(
      (await c.send('post', SESSION, { body: { login: A1_LOGIN, password: P3 } })).status,
    ).toBe(200);
    await lock(c, w, A1_LOGIN);
    w.at(1);
    expectRefused(await loginOn(c, d1, A1_LOGIN, P3, IPA), 59);
  });

  it('TC-R1-70-33 no trust of a login survives a password change that came after its verify', async () => {
    const pause = {
      armed: false,
      reached: (): void => undefined,
      gate: Promise.resolve(),
    };
    const hasher = (inner: PasswordHasher): PasswordHasher => ({
      hash: (password) => inner.hash(password),
      async verify(stored, password) {
        const result = await inner.verify(stored, password);
        if (pause.armed) {
          pause.armed = false;
          pause.reached();
          await pause.gate;
        }
        return result;
      },
      needsRehash: (stored) => inner.needsRehash(stored),
      dummyHash: inner.dummyHash,
    });
    const { w, c } = await setUp({ hasher });
    for (let run = 0; run < 20; run += 1) {
      const mobile = `98765100${String(run).padStart(2, '0')}`;
      await w.seedAccount({ ...A1, mobile, email: `run${String(run)}@example.test` });
      const d1 = jar();
      await signIn(c, w, d1, { login: mobile, at: run * 100 });
      const before = eventsOf(c, 'login_session_refused').length;
      const keysBefore = (await recordKeys(w)).length;

      let open = (): void => undefined;
      pause.gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const reached = new Promise<void>((resolve) => {
        pause.reached = resolve;
      });
      pause.armed = true;
      const paused = loginOn(c, jar(), mobile, P1, IPB);
      await reached;
      const changed = await changeOn(c, d1, P1, P3, IPA);
      expect(changed.status, `run ${String(run)}`).toBe(204);
      open();
      const res = await paused;
      expectError(res, 401, 'unauthorized');
      expect(sessionCookiesOf(res)).toEqual([]);
      expect(trustOf(res)).toBeUndefined();
      expect(eventsOf(c, 'login_session_refused')).toHaveLength(before + 1);
      // The old trust of D1 ended, and D1 has 1 new trust.
      expect(await recordKeys(w)).toHaveLength(keysBefore);
    }
  });

  it('TC-R1-70-35 the current-password check of the password change honours the trust', async () => {
    const { w, a1, c } = await setUp();
    const d1 = jar();
    const ta1 = await signIn(c, w, d1);
    const k2 = await w.login(c, A1_LOGIN, P1, IPB);
    const d2 = jar({ [SESSION_COOKIE]: k2.slice(`${SESSION_COOKIE}=`.length) });
    const hash = await storedHash(w, a1.id);
    await lock(c, w, A1_LOGIN);
    w.at(1);

    expectRefused(await changeOn(c, d2, P1, P3, IPB), 59);
    expect(await storedHash(w, a1.id)).toBe(hash);

    const done = await changeOn(c, d1, P1, P3, IPA);
    expect(done.status).toBe(204);
    expect(await w.auditEvents('account.password_change')).toHaveLength(1);
    expect(eventsOf(c, 'login_trust_revoked')).toHaveLength(1);
    expect(trustOf(done)).toBeDefined();

    // The trust is not a login: a trust cookie with no session gives 401.
    expectError(await changeOn(c, jar({ [TRUST_COOKIE]: ta1 }), P3, P1, IPA), 401, 'unauthorized');
  });
});
