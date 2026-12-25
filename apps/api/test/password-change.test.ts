// The password change of a candidate with a session (R1-06, design 16, owner answers Q9 and Q14):
// PUT /candidate/v1/account/password with { currentPassword, newPassword }. The route needs the
// session cookie and the Origin of the portal. A wrong current password uses the counter of the
// login limit (R1-46). The change writes the audit rows with the marker, never the hash, ends the other
// sessions, gives the current session a new token and sends the password notice.
import { createHmac } from 'node:crypto';
import { hashPassword, verifyPassword } from '@prb/accounts';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AccountRuntime, PasswordHasher } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { PASSWORD_DLT_ID } from './account-flows.js';
import { UUID_V4 } from './helpers.js';
import { candidateKeys } from './login-lock-world.js';
import {
  A1,
  ACCOUNT,
  ARGON2,
  IPA,
  P1,
  P2,
  P3,
  P4,
  SESSION,
  T0,
  UA,
  countingHasher,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionCookiesOf,
  sessionKeys,
  sessionTokenOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
  SESSION_COOKIE,
} from './account-world.js';

const world = useAccountWorld();

const PASSWORD = '/candidate/v1/account/password';
const EVIL = 'https://evil.example';
const REDACTED_CHANGED = { redacted: true, changed: true };
const A1_TO = '+919876500001';
// The approved text WBPRB_newpwd (R1-110) for A1. It has no password.
const PWD_TEXT =
  'Your new password for the UID : WBPRB26R0000001 is now active for West Bengal Police Recruitment Board. Thank you.';
// The pair delay of the 5th wrong try (R1-46).
const DELAY_SECONDS = 60;
// 00:00 IST of 2026-12-09 (18:30 UTC of 2026-12-08), in seconds after T0 (15:30 IST).
const NEXT_IST_DAY = 30_600;

function change(
  app: ApiApp,
  cookie: string | undefined,
  body: Record<string, unknown>,
  origin?: string | null,
): Promise<request.Response> {
  return app.send('put', PASSWORD, {
    body,
    ...(cookie === undefined ? {} : { cookie }),
    ...(origin === undefined ? {} : { origin }),
  });
}

function loginOf(app: ApiApp, login: string, password: string): Promise<request.Response> {
  return app.send('post', SESSION, { body: { login, password } });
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

// The notice jobs account_password_changed_sms of the test.
async function securityJobs(w: AccountWorld): Promise<unknown[]> {
  return (await w.jobPayloads()).filter((p) => p.templateCode === 'account_password_changed_sms');
}

// A hasher that writes the hash `next` to the row of the account after the check of the current
// password and before the write of the change (in the first hash after `race.armed`), as another
// request would.
function writesBeforeChange(
  w: AccountWorld,
  race: { armed: boolean; id: string; next: string },
): (inner: PasswordHasher) => PasswordHasher {
  return (inner) => ({
    async hash(password) {
      const result = await inner.hash(password);
      if (race.armed) {
        race.armed = false;
        await w.central((client) =>
          client.query('update public.candidate_account set password_hash = $1 where id = $2', [
            race.next,
            race.id,
          ]),
        );
      }
      return result;
    },
    verify: (stored, password) => inner.verify(stored, password),
    needsRehash: (stored) => inner.needsRehash(stored),
    dummyHash: inner.dummyHash,
  });
}

// The token of a Cookie header text __Host-prb_session=<token>.
function tokenOfCookie(cookie: string): string {
  return cookie.slice(`${SESSION_COOKIE}=`.length);
}

// The Redis key of the account counter of the login limit of an account (R1-46).
function attemptKey(w: AccountWorld, accountId: string): string {
  return candidateKeys(w, `account:${accountId}`, IPA).account;
}

describe('the password change', () => {
  it('TC-R1-06-07 a password change writes the marker and never the hash', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const seedChanges = (await w.auditChanges('candidate_account')).length;

    w.at(120);
    const done = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expect(done.status).toBe(204);
    expect(done.text).toBe('');

    const changes = (await w.auditChanges('candidate_account')).slice(seedChanges);
    expect(changes).toHaveLength(1);
    const row = changes[0] as {
      table_name: string;
      operation: string;
      row_key: unknown;
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(row.table_name).toBe('candidate_account');
    expect(row.operation).toBe('UPDATE');
    expect(row.row_key).toEqual({ id: a1.id });
    expect(row.old_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(row.new_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(Date.parse(String(row.new_row.password_changed_at))).toBe(T0 + 120_000);

    // No audit row of the test has a hash or a password.
    const text = JSON.stringify([await w.auditEvents(), await w.auditChanges()]);
    expect(text).not.toContain('$argon2id$');
    expectNoSecret(text, [P1, P3]);
    const stored = await storedHash(w, a1.id);
    expect(stored.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(stored, P3)).toBe(true);
  });

  it('TC-R1-06-65 a request that changes data needs the Origin of the portal', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const key = w.sessionKey(tokenOfCookie(k1));
    const original = await storedHash(w, a1.id);
    const body = { currentPassword: P1, newPassword: P3 };

    // A later clock: a request that moves the idle end sets lastSeenAt to T0+60.
    w.at(60);
    // (a) Another Origin and (b) no Origin: 403, and the session and the password do not change.
    expectError(await change(c, k1, body, EVIL), 403, 'forbidden');
    expectError(await change(c, k1, body, null), 403, 'forbidden');
    expect(await w.redis.hget(key, 'lastSeenAt')).toBe(String(T0));
    expect(await storedHash(w, a1.id)).toBe(original);
    expect(await w.auditEvents('account.password_change')).toEqual([]);
    const still = await loginOf(c, '9876500001', P1);
    expect(still.status).toBe(200);

    // A read with the header of (a) changes no data: 200.
    const read = await c.send('get', ACCOUNT, { cookie: k1, origin: EVIL });
    expect(read.status).toBe(200);

    // (c) The Origin of the portal: 204.
    const done = await change(c, k1, body);
    expect(done.status).toBe(204);
    expect(await verifyPassword(await storedHash(w, a1.id), P3)).toBe(true);
  });

  it('TC-R1-06-75 a password change ends the other sessions and gives a new token', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    const before = await w.auditCounts();
    const seedChanges = (await w.auditChanges('candidate_account')).length;

    const done = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expect(done.status).toBe(204);
    expect(sessionCookiesOf(done)).toHaveLength(1);
    const next = sessionTokenOf(done);
    expect(`${SESSION_COOKIE}=${next}`).not.toBe(k1);
    expect(`${SESSION_COOKIE}=${next}`).not.toBe(k2);

    // K1' gives 200; K1 and K2 give 401.
    const fresh = await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${next}` });
    expect(fresh.status).toBe(200);
    for (const cookie of [k1, k2]) {
      expectError(await c.send('get', ACCOUNT, { cookie }), 401, 'unauthorized');
    }

    // 1 audit_event and 1 audit_change with the marker.
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('account.password_change');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'account.password_change',
      actor_role: 'candidate',
      actor_id: a1.id,
      object_type: 'candidate_account',
      object_id: a1.id,
      ip: IPA,
      device: UA,
      request_id: done.headers['x-request-id'],
    });
    expect(events[0]?.request_id).toMatch(UUID_V4);
    const changes = (await w.auditChanges('candidate_account')).slice(seedChanges);
    expect(changes).toHaveLength(1);
    const row = changes[0] as {
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(row.old_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(row.new_row.password_hash).toEqual(REDACTED_CHANGED);

    // The password notice to the mobile number of A1.
    await w.idle();
    const notices = w.fs.sent.filter((m) => m.dltTemplateId === PASSWORD_DLT_ID);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.to).toBe(A1_TO);

    // 1 log line password_changed, with no password, token or full mobile number.
    const lines = eventsOf(c, 'password_changed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: a1.id,
      ip: IPA,
      requestId: done.headers['x-request-id'],
    });
    expectNoSecret(`${c.logs.text}\n${w.workerLog.text()}`, [
      P1,
      P3,
      next,
      tokenOfCookie(k1),
      tokenOfCookie(k2),
      '9876500001',
    ]);
    expectNoSecret(done.text, [P1, P3, next]);
  });

  it('TC-R1-06-76 a wrong current password uses the counter of the login', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const original = await storedHash(w, a1.id);

    // (a) 5 times P2: 422 current_password_wrong.
    for (let i = 0; i < 5; i += 1) {
      const res = await change(c, k1, { currentPassword: P2, newPassword: P3 });
      expectError(res, 422, 'current_password_wrong');
      expect(sessionCookiesOf(res)).toEqual([]);
    }
    // (b) P1 and P3: 429, the same counter as the login.
    const locked = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expectError(locked, 429, 'too_many_requests');
    expect(locked.headers['retry-after']).toBe(String(DELAY_SECONDS));
    // R1-72: the password change counts on the account (the hidden layer) only. The login gets
    // the 401 of a wrong password, not a 429.
    const login = await loginOf(c, '9876500001', P1);
    expectError(login, 401, 'unauthorized');
    expect(login.headers['retry-after']).toBeUndefined();

    // After the end of the delay, with a new session.
    w.at(DELAY_SECONDS + 1);
    const k3 = await w.login(c, '9876500001', P1);
    // (c) P1 and a password with the name: 422 password_personal_data.
    const personal = await change(c, k3, { currentPassword: P1, newPassword: 'ananyamondal' });
    expectError(personal, 422, 'password_personal_data');
    // (d) No cookie: 401.
    const anonymous = await change(c, undefined, { currentPassword: P1, newPassword: P3 });
    expectError(anonymous, 401, 'unauthorized');

    expect(await storedHash(w, a1.id)).toBe(original);
    expect(await w.auditEvents('account.password_change')).toEqual([]);
    expect(eventsOf(c, 'password_changed')).toEqual([]);
    const answers = [locked, personal, anonymous].map((res) => res.text).join('\n');
    expectNoSecret(`${answers}\n${c.logs.text}`, [P1, P2, P3]);
  });

  it('TC-R1-06-76 a body of another form gives 400 and takes no try', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const original = await storedHash(w, a1.id);

    for (const body of [
      { currentPassword: P1 },
      { newPassword: P3 },
      { currentPassword: P1, newPassword: P3, extra: 'x' },
      { currentPassword: 1, newPassword: P3 },
      { currentPassword: P1, newPassword: 'x'.repeat(513) },
      { currentPassword: 'x'.repeat(513), newPassword: P3 },
    ]) {
      expectError(await change(c, k1, body), 400, 'bad_request');
    }
    // No 400 took a try: the login deleted the counter, and it is still not there.
    expect(await w.redis.hget(attemptKey(w, a1.id), 'count')).toBeNull();
    expect(await w.keys('login:lim:*')).toEqual([]);
    // A long new password within 512 units: the rules give 422.
    const long = await change(c, k1, { currentPassword: P1, newPassword: 'x'.repeat(512) });
    expectError(long, 422, 'password_too_long');
    const short = await change(c, k1, { currentPassword: P1, newPassword: 'short' });
    expectError(short, 422, 'password_too_short');
    expect(await storedHash(w, a1.id)).toBe(original);
    // The tries that passed the check of the current password reset the counter.
    expect(await w.redis.hget(attemptKey(w, a1.id), 'count')).toBeNull();
  });

  it('TC-R1-06-76 a newer password between the check and the write gives current_password_wrong', async () => {
    const w = world();
    const a1 = await w.seedA1();
    // The hasher writes a newer hash (of P4) after the check of the current password and before
    // the write of the change, as another request would.
    const newer = await hashPassword(P4, ARGON2);
    let armed = false;
    const racing = (inner: PasswordHasher): PasswordHasher => ({
      async hash(password) {
        const result = await inner.hash(password);
        if (armed) {
          armed = false;
          await w.central((client) =>
            client.query('update public.candidate_account set password_hash = $1 where id = $2', [
              newer,
              a1.id,
            ]),
          );
        }
        return result;
      },
      verify: (stored, password) => inner.verify(stored, password),
      needsRehash: (stored) => inner.needsRehash(stored),
      dummyHash: inner.dummyHash,
    });
    const c = await w.c({ hasher: racing });
    const k1 = await w.login(c, '9876500001', P1);

    armed = true;
    const res = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expectError(res, 422, 'current_password_wrong');
    expect(sessionCookiesOf(res)).toEqual([]);

    // The newer hash stays, no audit_event of the change, the session stays, no try is counted.
    expect(await storedHash(w, a1.id)).toBe(newer);
    expect(await w.auditEvents('account.password_change')).toEqual([]);
    expect((await c.send('get', ACCOUNT, { cookie: k1 })).status).toBe(200);
    expect(await w.redis.hget(attemptKey(w, a1.id), 'count')).toBeNull();
    expect(eventsOf(c, 'password_changed')).toEqual([]);
    expectNoSecret(c.logs.text, [P1, P3, P4, newer]);
  });

  it('TC-R1-06-75 (Redis error) after the commit each step runs, and an error gives 500 with changeCommitted', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    // The session set of A1 becomes a text: the rotation and the end of all sessions fail
    // (WRONGTYPE).
    const sessionSet = `sess:acct:${createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
      .update(`account:${a1.id}`)
      .digest('hex')}`;
    expect(await w.redis.exists(sessionSet)).toBe(1);
    await w.redis.set(sessionSet, 'broken');

    const k1Key = w.sessionKey(tokenOfCookie(k1));
    const k1Before = await w.redis.hgetall(k1Key);
    const res = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expectError(res, 500, 'internal_error');
    expect(sessionCookiesOf(res)).toEqual([]);
    // The rotation and the end of all sessions failed before they deleted a key: the session of
    // K1 is still there, with the same record.
    expect(await w.redis.hgetall(k1Key)).toStrictEqual(k1Before);
    // The password changed, and the steps after the rotation ran.
    expect(await verifyPassword(await storedHash(w, a1.id), P3)).toBe(true);
    expect(await w.auditEvents('account.password_change')).toHaveLength(1);
    await w.idle();
    expect(w.fs.sent.filter((m) => m.dltTemplateId === PASSWORD_DLT_ID)).toHaveLength(1);
    expect(eventsOf(c, 'password_changed')).toHaveLength(1);
    const failed = eventsOf(c, 'password_change_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      changeCommitted: true,
      errorName: 'ReplyError',
      requestId: res.headers['x-request-id'],
    });
    expectNoSecret(c.logs.text, [P1, P3, tokenOfCookie(k1), 'WRONGTYPE']);
  });

  it('TC-R1-06-75 (rotation error) when the rotation fails, all sessions end, and the answer is 500', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    // The rotation fails; the end of all sessions works.
    const sessions = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false }).sessions;
    sessions.rotate = () => Promise.reject(new Error('rotation failed'));

    const res = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expectError(res, 500, 'internal_error');
    expect(sessionCookiesOf(res)).toEqual([]);
    expect(await verifyPassword(await storedHash(w, a1.id), P3)).toBe(true);
    // The fallback ended all sessions of A1: K1 and K2 give 401.
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
    expectError(await c.send('get', ACCOUNT, { cookie: k2 }), 401, 'unauthorized');
    expect(await sessionKeys(w)).toEqual([]);
    await w.idle();
    expect(w.fs.sent.filter((m) => m.dltTemplateId === PASSWORD_DLT_ID)).toHaveLength(1);
    const failed = eventsOf(c, 'password_change_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ changeCommitted: true, errorName: 'Error' });
  });

  it('TC-R1-06-112 a new password equal to the current password gives 422 password_same, with no hash and no notice', async () => {
    const w = world();
    // The password of the account has U+00E9 (NFC); the NFD form has U+0065 U+0301.
    const p1n = `${P3}\u00e9`;
    const p1nNfd = `${P3}e\u0301`;
    expect(p1nNfd.normalize('NFC')).toBe(p1n);
    const a1 = await w.seedAccount({ ...A1, password: p1n });
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });
    const k1 = await w.login(c, '9876500001', p1n);
    const original = await storedHash(w, a1.id);
    calls.hash = 0;

    // (a) the same text and (b) the same password in NFD: 422 password_same, no hash.
    for (const newPassword of [p1n, p1nNfd]) {
      const res = await change(c, k1, { currentPassword: p1n, newPassword });
      expectError(res, 422, 'password_same');
      expect(sessionCookiesOf(res)).toEqual([]);
    }
    expect(calls.hash).toBe(0);
    // (c) A wrong current password: the compare comes only after the check.
    const wrong = await change(c, k1, { currentPassword: P2, newPassword: p1n });
    expectError(wrong, 422, 'current_password_wrong');

    expect(await storedHash(w, a1.id)).toBe(original);
    expect(await w.auditEvents('account.password_change')).toEqual([]);
    expect(await securityJobs(w)).toEqual([]);
    expect(eventsOf(c, 'password_changed')).toEqual([]);
    expect((await c.send('get', ACCOUNT, { cookie: k1 })).status).toBe(200);
    expectNoSecret(c.logs.text, [p1n, p1nNfd, P2]);
  });

  it('TC-R1-06-113 the 4th password change of an IST day gives 429 until the end of the IST day', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });
    let cookie = await w.login(c, '9876500001', P1);

    // 3 changes in the IST day. Between them a wrong current password, which does not count.
    const steps: [string, string][] = [
      [P1, P3],
      [P3, P4],
      [P4, P2],
    ];
    for (const [index, [from, to]] of steps.entries()) {
      if (index === 1) {
        const wrong = await change(c, cookie, { currentPassword: P1, newPassword: P4 });
        expectError(wrong, 422, 'current_password_wrong');
      }
      const done = await change(c, cookie, { currentPassword: from, newPassword: to });
      expect(done.status).toBe(204);
      cookie = `${SESSION_COOKIE}=${sessionTokenOf(done)}`;
    }

    // The 4th change at T0+60: 429 with the seconds to 00:00 IST, no hash and no verify.
    w.at(60);
    const before = { ...calls };
    const limited = await change(c, cookie, { currentPassword: P2, newPassword: P1 });
    expectError(limited, 429, 'too_many_requests');
    expect(limited.headers['retry-after']).toBe(String(NEXT_IST_DAY - 60));
    expect(sessionCookiesOf(limited)).toEqual([]);
    expect(calls).toEqual(before);
    expect(await verifyPassword(await storedHash(w, a1.id), P2)).toBe(true);
    expect(await securityJobs(w)).toHaveLength(3);
    expect(await w.auditEvents('account.password_change')).toHaveLength(3);
    // The key has the keyed hash of the account and the IST day, never the account ID.
    const keys = await w.keys('pwchange:*');
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^pwchange:[0-9a-f]{64}:2026-12-08$/);
    expect(keys.join('\n')).not.toContain(a1.id);

    // The next IST day: a change is allowed again.
    w.at(NEXT_IST_DAY);
    const next = await w.login(c, '9876500001', P2);
    const again = await change(c, next, { currentPassword: P2, newPassword: P1 });
    expect(again.status).toBe(204);
    expect(await verifyPassword(await storedHash(w, a1.id), P1)).toBe(true);
    expect(await securityJobs(w)).toHaveLength(4);
    expectNoSecret(c.logs.text, [P1, P2, P3, P4]);
  });

  it('TC-R1-06-118 a login rehash between the check and the write does not refuse the change', async () => {
    const w = world();
    const a1 = await w.seedA1();
    // A new hash of the same password P1 (another salt), as a login rehash writes it.
    const race = { armed: false, id: a1.id, next: await hashPassword(P1, ARGON2) };
    const c = await w.c({ hasher: writesBeforeChange(w, race) });
    const k1 = await w.login(c, '9876500001', P1);

    race.armed = true;
    const res = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expect(race.armed).toBe(false);
    expect(res.status).toBe(204);
    expect(sessionCookiesOf(res)).toHaveLength(1);
    expect(await verifyPassword(await storedHash(w, a1.id), P3)).toBe(true);
    expect(await w.auditEvents('account.password_change')).toHaveLength(1);
    expect(eventsOf(c, 'password_changed')).toHaveLength(1);
    expectNoSecret(c.logs.text, [P1, P3, race.next]);
  });

  it('TC-R1-110-97 a password change sends the password text, and a refused change sends nothing', async () => {
    const w = world();
    const a1 = await w.seedA1();
    expect(a1.registrationNo).toBe('WBPRB26R0000001');
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);

    // (a) A correct change. The test has no OTP: each job is a notice job.
    const done = await change(c, k1, { currentPassword: P1, newPassword: P3 });
    expect(done.status).toBe(204);
    const jobs = await w.jobPayloads();
    // The SMS, and the e-mail of R1-122.
    expect(jobs).toHaveLength(2);
    const sms = jobs.find((job) => job.channel === 'sms');
    expect(sms).toMatchObject({
      templateCode: 'account_password_changed_sms',
      channel: 'sms',
      recipient: '9876500001',
      purpose: 'account_security_notice',
    });
    expect(sms?.variables).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
    await w.idle();
    expect(w.fs.sent.map((m) => [m.to, m.dltTemplateId, m.text])).toEqual([
      [A1_TO, PASSWORD_DLT_ID, PWD_TEXT],
    ]);
    expect(await w.auditEvents('account.password_change')).toHaveLength(1);

    // (b) A wrong current password and (c) no session: no notice and no audit event of a change.
    const k2 = `${SESSION_COOKIE}=${sessionTokenOf(done)}`;
    const body = { currentPassword: P2, newPassword: P4 };
    expectError(await change(c, k2, body), 422, 'current_password_wrong');
    const anonymous = { currentPassword: P3, newPassword: P4 };
    expectError(await change(c, undefined, anonymous), 401, 'unauthorized');
    await w.idle();
    expect(await w.jobPayloads()).toHaveLength(2);
    expect(w.fs.sent).toHaveLength(1);
    expect(await w.auditEvents('account.password_change')).toHaveLength(1);
    expectNoSecret(JSON.stringify([jobs, w.fs.sent]), [P1, P2, P3, P4]);
  });
});
