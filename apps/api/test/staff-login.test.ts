// Login step 1 of the admin group M (R1-07): the password. The answer does not tell which part is
// wrong, each try runs exactly 1 verify, the bounds of the body, the lock of the account, the limit
// of 1 IP address, the Origin rule, SQL text in the input, and the staff login is separate from the
// candidate login.
import { hashPassword } from '@prb/accounts';
import type { StaffPasswordHasher } from '@prb/staff';
import { accountTestEnv, notifyTestEnv } from '@prb/testing';
import { seedCandidateAccount } from '@prb/test-world';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import { LogCapture } from './helpers.js';
import { PW } from './staff-probes.js';
import {
  IPA,
  IPB,
  ME,
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  Q1,
  Q2,
  Q3,
  Q4,
  SESSION,
  STAFF_COOKIE,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  setCookiesOf,
  staffRow,
  staffSessionKeys,
  expectActor,
  useStaffWorld,
  withBlockedAudit,
  type Seeded,
  type Server,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

// A hasher that counts the calls of verify.
function countingHasher(calls: { verify: number }) {
  return (inner: StaffPasswordHasher): StaffPasswordHasher => ({
    hash: (password) => inner.hash(password),
    verify(stored, password) {
      calls.verify += 1;
      return inner.verify(stored, password);
    },
    needsRehash: (stored) => inner.needsRehash(stored),
    dummyHash: inner.dummyHash,
  });
}

describe('login step 1', () => {
  it('TC-R1-07-17 step 1 gives only the pending cookie, and the pending cookie is not a session', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const { res, pending } = await w.step1(m, sa1);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ next: 'totp' });
    const cookies = setCookiesOf(res);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(PENDING_SET_COOKIE);
    expect(cookies[0]).not.toContain('Domain');
    expect(pending).toBeDefined();
    const cookie = pending ?? '';
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
    expectError(await m.send('post', PW, { cookie }), 401, 'unauthorized');
    expect(await w.auditEvents('staff.login')).toEqual([]);
  });

  it('TC-R1-07-18 an account with no 2FA gets next enrol', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { res, pending } = await w.step1(m, pu3);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ next: 'enrol' });
    expect(pending).toBeDefined();
    expect(setCookiesOf(res).filter((text) => text.startsWith(`${STAFF_COOKIE}=`))).toEqual([]);
  });

  it('TC-R1-07-19 the answer does not tell which part is wrong, and each try runs exactly 1 verify', async () => {
    const w = world();
    await w.seed('SA1');
    await w.seed('PU1', { status: 'disabled' });
    const calls = { verify: 0 };
    const m = await w.m({ hasher: countingHasher(calls) });
    const wrong: [string, string][] = [
      ['nobody@prb.example.test', Q1],
      ['sa1@prb.example.test', Q2],
      ['pu1@prb.example.test', Q4],
    ];
    for (const [email, password] of wrong) {
      const before = calls.verify;
      const res = await m.send('post', SESSION, { body: { email, password } });
      expectError(res, 401, 'unauthorized');
      expect(setCookiesOf(res)).toEqual([]);
      expect(calls.verify - before, email).toBe(1);
    }
    const res = await m.send('post', SESSION, {
      body: { email: ' SA1@PRB.Example.Test', password: Q1 },
    });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-07-19 (vle_operator) step 1 refuses a vle_operator account exactly as a wrong password', async () => {
    const w = world();
    const vo1 = await w.seed('VO1');
    const calls = { verify: 0 };
    const m = await w.m({ hasher: countingHasher(calls) });
    // The right password: the same answer and the same work as a wrong password (design §5.1: the
    // VLE requests are in the candidate group).
    for (let i = 0; i < 5; i += 1) {
      const before = calls.verify;
      const { res, pending } = await w.step1(m, vo1);
      expectError(res, 401, 'unauthorized');
      expect(pending).toBeUndefined();
      expect(setCookiesOf(res)).toEqual([]);
      expect(calls.verify - before).toBe(1);
    }
    const failed = await w.auditEvents('staff.login_failed');
    expect(failed).toHaveLength(5);
    expect(failed[0]).toMatchObject({
      actor_id: vo1.account.id,
      actor_role: 'vle_operator',
      object_id: vo1.account.id,
      new_value: { emailMasked: 'vo***@prb.example.test' },
    });
    const lockedVo = await w.auditEvents('staff.login_locked');
    expect(lockedVo).toHaveLength(1);
    expect(lockedVo[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    // Each refusal counts as a failure: the 6th try from the same IP address within 60 s is
    // delayed.
    expectError((await w.step1(m, vo1)).res, 429, 'too_many_requests');
    expect(await w.auditEvents('staff.login')).toEqual([]);
    expect(await staffSessionKeys(w)).toEqual([]);
  });

  it('TC-R1-07-64 (first password expiry) step 1 refuses an expired first password exactly as a wrong password', async () => {
    const w = world();
    const sa1 = await w.seed('SA1', { mustChange: true });
    const calls = { verify: 0 };
    const m = await w.m({ hasher: countingHasher(calls) });
    // The seed made the first password at T0: it ends at T0 + 72 h (the default of
    // STAFF_FIRST_PASSWORD_TTL_SECONDS).
    w.at(259_199);
    const inTime = await w.step1(m, sa1);
    expect(inTime.res.status).toBe(200);
    expect(inTime.res.body).toStrictEqual({ next: 'totp' });

    w.at(259_200);
    for (let i = 0; i < 5; i += 1) {
      const before = calls.verify;
      const { res, pending } = await w.step1(m, sa1);
      expectError(res, 401, 'unauthorized');
      expect(pending).toBeUndefined();
      expect(setCookiesOf(res)).toEqual([]);
      expect(calls.verify - before).toBe(1);
    }
    const failed = await w.auditEvents('staff.login_failed');
    expect(failed).toHaveLength(5);
    expect(failed[0]).toMatchObject({
      actor_id: sa1.account.id,
      actor_role: 'super_admin',
      object_type: 'staff_account',
      object_id: sa1.account.id,
    });
    expect(failed[0]?.new_value).toStrictEqual({
      emailMasked: 'sa***@prb.example.test',
      reason: 'first_password_expired',
    });
    const lines = eventsOf(m, 'staff_login_failed');
    expect(lines.at(-1)).toMatchObject({
      accountId: sa1.account.id,
      reason: 'first_password_expired',
    });
    expectNoSecret(m.logs.text, [sa1.password]);
    // Each refusal counts as a failure: 5 tries write 1 staff.login_locked, the 6th from the same
    // IP address within 60 s is delayed.
    const lockedExpired = await w.auditEvents('staff.login_locked');
    expect(lockedExpired).toHaveLength(1);
    expect(lockedExpired[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    expectError((await w.step1(m, sa1)).res, 429, 'too_many_requests');
    expect(await staffSessionKeys(w)).toEqual([]);
  });

  it('TC-R1-07-20 the bounds of the body of step 1', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { verify: 0 };
    const m = await w.m({ hasher: countingHasher(calls) });
    const email = sa1.account.email;
    const refused: unknown[] = [
      {},
      { email: '', password: Q1 },
      { email: `${'a'.repeat(255 - '@prb.example.test'.length)}@prb.example.test`, password: Q1 },
      { email, password: 'a'.repeat(257) },
      { email, password: Q1, role: 'super_admin', actorId: 'x' },
    ];
    expect((refused[2] as { email: string }).email).toHaveLength(255);
    for (const body of refused) {
      expectError(await m.send('post', SESSION, { body }), 400, 'bad_request');
    }
    expect(calls.verify).toBe(0);
    expect(await w.keys('staff:lim:*')).toEqual([]);

    expectError(
      await m.send('post', SESSION, { body: { email, password: 'é'.repeat(256) } }),
      401,
      'unauthorized',
    );
    expect(calls.verify).toBe(1);

    const res = await request(m.server)
      .post(SESSION)
      .set('X-Forwarded-For', IPA)
      .set('User-Agent', UA)
      .set('Origin', 'https://console.prb.example.test')
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify({ email, password: Q1 }));
    expectError(res, 415, 'unsupported_media_type');
    expect(calls.verify).toBe(1);
  });

  it('TC-R1-07-21 5 wrong passwords delay step 1 for 60 s', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { verify: 0 };
    const m = await w.m({ hasher: countingHasher(calls) });
    for (let second = 0; second < 5; second += 1) {
      w.at(second);
      const { res } = await w.step1(m, sa1, { password: Q2 });
      expectError(res, 401, 'unauthorized');
    }
    expect(calls.verify).toBe(5);
    const locked = eventsOf(m, 'staff_login_locked');
    expect(locked).toHaveLength(1);
    expect(locked[0]).toMatchObject({
      emailMasked: 'sa***@prb.example.test',
      scope: 'account_ip',
      seconds: 60,
    });
    expect(locked[0]).not.toHaveProperty('ip');
    expectNoSecret(m.logs.text, [Q1, Q2]);

    w.at(5);
    const early = (await w.step1(m, sa1)).res;
    expectError(early, 429, 'too_many_requests');
    expect(early.headers['retry-after']).toBe('59');
    // The refused try verifies the dummy hash.
    expect(calls.verify).toBe(6);
    w.at(63);
    const late = (await w.step1(m, sa1)).res;
    expectError(late, 429, 'too_many_requests');
    expect(late.headers['retry-after']).toBe('1');
    w.at(64);
    const { res, pending } = await w.step1(m, sa1);
    expect(res.status).toBe(200);
    expect(pending).toBeDefined();
    // After the 200, the pair counter is gone and the account counter has no count.
    expect(await w.keys('staff:lim:p:*')).toEqual([]);
    for (const key of await w.keys('staff:lim:a:*')) {
      expect(await w.redis.hget(key, 'count')).toBeNull();
    }
  });

  it('TC-R1-07-19 (audit) a failed step 1 writes 1 audit event staff.login_failed, with no e-mail of an unknown login', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1', { status: 'disabled' });
    const m = await w.m();
    const before = await w.auditCounts();
    const unknown = await m.send('post', SESSION, {
      body: { email: 'nobody@prb.example.test', password: Q1 },
      ip: IPA,
    });
    expectError(unknown, 401, 'unauthorized');
    const known = (await w.step1(m, sa1, { password: Q2, ip: IPA })).res;
    expectError(known, 401, 'unauthorized');
    const disabled = (await w.step1(m, pu1, { ip: IPA })).res;
    expectError(disabled, 401, 'unauthorized');
    // 1 event for each try, with no data change.
    expect(await w.auditCounts()).toEqual({ event: before.event + 3, change: before.change });
    const events = await w.auditEvents('staff.login_failed');
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({
      actor_id: null,
      actor_role: 'anonymous',
      object_type: 'staff_account',
      object_id: null,
      ip: IPA,
      device: UA,
      request_id: unknown.headers['x-request-id'],
    });
    expect(events[0]?.new_value).toStrictEqual({ emailMasked: 'no***@prb.example.test' });
    expectActor(events[1] ?? {}, sa1.account, IPA, known);
    expect(events[1]).toMatchObject({ object_type: 'staff_account', object_id: sa1.account.id });
    expect(events[1]?.new_value).toStrictEqual({ emailMasked: 'sa***@prb.example.test' });
    expectActor(events[2] ?? {}, pu1.account, IPA, disabled);
    expect(events[2]).toMatchObject({ object_id: pu1.account.id });
    const audit = JSON.stringify(await w.auditEvents());
    expect(audit).not.toContain('nobody@');
    expectNoSecret(audit, [Q1, Q2, sa1.password, pu1.password]);
  });

  it('TC-R1-07-19 (audit fails) a failed audit write of a failed step 1 gives 500 and 1 log line', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const before = await w.auditCounts();
    const [unknown, known] = await withBlockedAudit(w, 'staff.login_failed', async () => [
      await m.send('post', SESSION, { body: { email: 'nobody@prb.example.test', password: Q1 } }),
      (await w.step1(m, sa1, { password: Q2 })).res,
    ]);
    for (const res of [unknown, known]) {
      expectError(res, 500, 'internal_error');
      expect(setCookiesOf(res)).toEqual([]);
    }
    expect(eventsOf(m, 'staff_login_error')).toHaveLength(2);
    expect(await w.auditCounts()).toEqual(before);
    expectNoSecret(m.logs.text, [Q1, Q2]);
  });

  it('TC-R1-07-21 (audit) the lock writes 1 audit event staff.login_locked, and a locked try writes none', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const before = await w.auditCounts();
    let last;
    for (let second = 0; second < 5; second += 1) {
      w.at(second);
      last = (await w.step1(m, sa1, { password: Q2, ip: IPA })).res;
      expectError(last, 401, 'unauthorized');
    }
    w.at(5);
    expectError((await w.step1(m, sa1)).res, 429, 'too_many_requests');
    expect(await w.auditCounts()).toEqual({ event: before.event + 6, change: before.change });
    expect(await w.auditEvents('staff.login_failed')).toHaveLength(5);
    const locked = await w.auditEvents('staff.login_locked');
    expect(locked).toHaveLength(1);
    if (last === undefined) throw new Error('no answer');
    expectActor(locked[0] ?? {}, sa1.account, IPA, last);
    expect(locked[0]).toMatchObject({ object_type: 'staff_account', object_id: sa1.account.id });
    expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    // An e-mail with no account: the lock event has no actor and no object, its new_value has only
    // the scope and the seconds (R1-46), and no audit row has the e-mail.
    for (let second = 6; second < 11; second += 1) {
      w.at(second);
      const res = await m.send('post', SESSION, {
        body: { email: 'nobody@prb.example.test', password: Q1 },
        ip: IPB,
      });
      expectError(res, 401, 'unauthorized');
    }
    const lockedUnknown = (await w.auditEvents('staff.login_locked'))[1];
    expect(lockedUnknown).toMatchObject({
      actor_id: null,
      actor_role: 'anonymous',
      object_id: null,
    });
    expect(lockedUnknown?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    expect(JSON.stringify(await w.auditEvents())).not.toContain('nobody@');
  });

  it('TC-R1-07-22 the 21st login request of 1 IP address in 600 s gives 429', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const before = await w.auditCounts();
    for (let index = 0; index < 20; index += 1) {
      const res = await m.send('post', SESSION, {
        body: { email: `nobody${String(index)}@prb.example.test`, password: Q1 },
      });
      expectError(res, 401, 'unauthorized');
    }
    const limited = (await w.step1(m, sa1)).res;
    expectError(limited, 429, 'too_many_requests');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await w.step1(m, sa1, { ip: IPB })).res.status).toBe(200);
    expect(await w.keys('staff:ip:*')).toHaveLength(2);
    w.at(600);
    expect((await w.step1(m, sa1)).res.status).toBe(200);
    // 1 audit event staff.login_failed for each of the 20 wrong logins, none for a 429.
    expect(await w.auditCounts()).toEqual({ event: before.event + 20, change: before.change });
    expect(await w.auditEvents('staff.login_failed')).toHaveLength(20);
  });

  it('TC-R1-07-23 a step 1 with another Origin gives 403 before any work', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { verify: 0 };
    const m = await w.m({ hasher: countingHasher(calls) });
    for (const origin of [
      null,
      'https://portal.prb.example.test',
      'https://console.prb.example.test.evil.test',
      'null',
    ]) {
      const res = await m.send('post', SESSION, {
        body: { email: sa1.account.email, password: Q1 },
        origin,
      });
      expectError(res, 403, 'forbidden');
      expect(setCookiesOf(res)).toEqual([]);
    }
    expect(calls.verify).toBe(0);
    expect(await w.keys('staff:lim:*')).toEqual([]);
  });

  it('TC-R1-07-24 SQL text in the e-mail or in X-Forwarded-For gives 400 and changes no row', async () => {
    const w = world();
    await w.seed('SA1');
    const m = await w.m();
    const count = async (): Promise<number> =>
      w.central(async (c) => {
        const result = await c.query<{ n: number }>(
          'select count(*)::int as n from public.staff_account',
        );
        return result.rows[0]?.n ?? -1;
      });
    const rows = await count();
    const answers = [
      await m.send('post', SESSION, { body: { email: "' OR 1=1--@x.test", password: Q1 } }),
      await m.send('post', SESSION, {
        body: { email: "sa1@prb.example.test' --", password: Q1 },
      }),
      await m.send('post', SESSION, {
        body: { email: 'sa1@prb.example.test', password: Q1 },
        ip: "1.2.3.4'; drop table staff_account;--",
      }),
    ];
    for (const res of answers) {
      expectError(res, 400, 'bad_request');
      expect(res.text).not.toMatch(/select|insert|drop|stack|at .*\.js/i);
    }
    expect(await count()).toBe(rows);
  });

  it('TC-R1-07-25 the staff login and the candidate login are separate', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();

    // The candidate group C with the settings of R1-06, and the candidate account A1.
    const config = loadApiConfig({
      ...notifyTestEnv(),
      ...accountTestEnv(),
      NODE_ENV: 'test',
      TRUST_PROXY_HOPS: '1',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: w.pg.appUrl,
      REDIS_URL: w.ownRedis.url,
      LOG_LEVEL: 'info',
    });
    const app = await createApp(config, {
      logStream: new LogCapture(),
      account: { now: () => w.now() },
    });
    await app.init();
    try {
      const c = app.getHttpServer() as Server;
      const portal = 'https://portal.prb.example.test';
      const mobile = '9876500001';
      const password = Q2;
      const a1 = await seedCandidateAccount(w.pg, { mobile, email: 'ananya@example.test' });
      const passwordHash = await hashPassword(password, {
        memoryKib: 19456,
        timeCost: 2,
        parallelism: 1,
      });
      await w.central(async (client) => {
        await client.query('begin');
        await client.query(
          "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test seed', true)",
        );
        await client.query(
          'update public.candidate_account set password_hash = $1 where id = $2::uuid',
          [passwordHash, a1.id],
        );
        await client.query('commit');
      });
      const candidateLogin = await request(c)
        .post('/candidate/v1/session')
        .set('X-Forwarded-For', IPA)
        .set('User-Agent', UA)
        .set('Origin', portal)
        .send({ login: mobile, password });
      expect(candidateLogin.status).toBe(200);
      const ct = setCookiesOf(candidateLogin)
        .map((text) => /^__Host-prb_session=([A-Za-z0-9_-]{43});/.exec(text)?.[1])
        .find((token) => token !== undefined);
      expect(ct).toBeDefined();
      const candidateToken = ct ?? '';

      // (a) The candidate group has no staff login.
      const a = await request(c)
        .post(SESSION)
        .set('X-Forwarded-For', IPA)
        .set('Origin', portal)
        .send({ email: sa1.account.email, password: Q1 });
      expect(a.status).toBe(404);
      // (b) and (c) A candidate token is not a staff session.
      expectError(
        await m.send('get', ME, { cookie: `${STAFF_COOKIE}=${candidateToken}` }),
        401,
        'unauthorized',
      );
      expectError(
        await m.send('get', ME, { cookie: `__Host-prb_session=${candidateToken}` }),
        401,
        'unauthorized',
      );
      // (d) A staff token is not a candidate session.
      const staffCookie = await w.login(m, sa1);
      const st = staffCookie.slice(STAFF_COOKIE.length + 1);
      const d = await request(c)
        .get('/candidate/v1/account')
        .set('X-Forwarded-For', IPA)
        .set('Origin', portal)
        .set('Cookie', `__Host-prb_session=${st}`);
      expectError(d, 401, 'unauthorized');

      expect(await staffSessionKeys(w)).toHaveLength(1);
      const candidateKeys = (await w.keys('sess:*')).filter((key) => !key.startsWith('sess:gen:'));
      expect(candidateKeys.length).toBeGreaterThan(0);
      for (const key of await w.keys('*sess*')) {
        expect(key, key).toMatch(/^(staff:sess:|sess:)/);
      }
      expect(PENDING_COOKIE).not.toBe('__Host-prb_session');
    } finally {
      await app.close();
    }
  });
});

// Lower Argon2 settings than the app (time cost 1, the app has 2).
const ARGON2_T1 = { memoryKib: 19456, timeCost: 1, parallelism: 1 };
const HASH_T1_PREFIX = '$argon2id$v=19$m=19456,t=1,p=1$';
const HASH_T2_PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$';
const REDACTED_CHANGED = { redacted: true, changed: true };

// SA1 with a hash of its password with ARGON2_T1. The row changes with no trigger (a test seed).
async function seedOldHash(w: StaffWorld): Promise<{ sa1: Seeded; oldHash: string }> {
  const sa1 = await w.seed('SA1');
  const oldHash = await hashPassword(sa1.password, ARGON2_T1);
  expect(oldHash.startsWith(HASH_T1_PREFIX)).toBe(true);
  await w.pg.guardOff('prb_central', (c) =>
    c.query('update public.staff_account set password_hash = $1 where id = $2', [
      oldHash,
      sa1.account.id,
    ]),
  );
  return { sa1, oldHash };
}

async function storedHash(w: StaffWorld, id: string): Promise<string> {
  return String((await staffRow(w, id))?.password_hash);
}

describe('the rehash at the login', () => {
  it('TC-R1-07-10 (rehash) step 1 makes the hash again when the settings are higher, with 1 audit event', async () => {
    const w = world();
    const { sa1, oldHash } = await seedOldHash(w);
    const counts = await w.auditCounts();
    const seedChanges = (await w.auditChanges('staff_account')).length;
    const m = await w.m();

    const { res, pending } = await w.step1(m, sa1, { ip: IPA });
    expect(res.status).toBe(200);
    expect(pending).toBeDefined();
    const after = await storedHash(w, sa1.account.id);
    expect(after.startsWith(HASH_T2_PREFIX)).toBe(true);
    expect(await m.runtime().hasher.verify(after, sa1.password)).toBe(true);
    expect((await staffRow(w, sa1.account.id))?.password_must_change).toBe(false);
    expect(await w.auditCounts()).toEqual({ event: counts.event + 1, change: counts.change + 1 });

    const events = await w.auditEvents('staff.password_rehash');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(events[0]).toMatchObject({
      object_type: 'staff_account',
      object_id: sa1.account.id,
      old_value: null,
      new_value: null,
    });
    const changes = (await w.auditChanges('staff_account')).slice(seedChanges);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      operation: 'UPDATE',
      old_row: { password_hash: REDACTED_CHANGED },
      new_row: { password_hash: REDACTED_CHANGED },
    });
    expectNoSecret(JSON.stringify([...events, ...changes]), [sa1.password, oldHash, after]);
    expectNoSecret(m.logs.text, [sa1.password, oldHash, after]);

    // A second step 1: the hash has the settings, so no new hash and no new audit row.
    const counts2 = await w.auditCounts();
    expect((await w.step1(m, sa1, { ip: IPA })).res.status).toBe(200);
    expect(await storedHash(w, sa1.account.id)).toBe(after);
    expect(await w.auditCounts()).toEqual(counts2);
  });

  it('TC-R1-07-10 (rehash race) a rehash does not write over a newer password hash', async () => {
    const w = world();
    const { sa1, oldHash } = await seedOldHash(w);
    const newer = await hashPassword(Q3, { ...ARGON2_T1, timeCost: 2 });
    // The new hash is made, then another change of the password writes the row first (with no
    // trigger: only the race matters here).
    const racing = (inner: StaffPasswordHasher): StaffPasswordHasher => ({
      ...inner,
      async hash(password) {
        const result = await inner.hash(password);
        await w.pg.guardOff('prb_central', (c) =>
          c.query('update public.staff_account set password_hash = $1 where id = $2', [
            newer,
            sa1.account.id,
          ]),
        );
        return result;
      },
    });
    const counts = await w.auditCounts();
    const m = await w.m({ hasher: racing });

    expect((await w.step1(m, sa1)).res.status).toBe(200);
    expect(await storedHash(w, sa1.account.id)).toBe(newer);
    expect(await w.auditCounts()).toEqual(counts);
    expect(await w.auditEvents('staff.password_rehash')).toEqual([]);
    expect(eventsOf(m, 'staff_password_rehash_failed')).toEqual([]);
    expectNoSecret(m.logs.text, [sa1.password, Q3, oldHash, newer]);
  });

  it('TC-R1-07-10 (rehash failure) a failed rehash gives 1 log line and step 1 works', async () => {
    const w = world();
    const { sa1, oldHash } = await seedOldHash(w);
    const failing = (inner: StaffPasswordHasher): StaffPasswordHasher => ({
      ...inner,
      hash: () => Promise.reject(new Error('hash_failed')),
    });
    const counts = await w.auditCounts();
    const m = await w.m({ hasher: failing });

    const { res } = await w.step1(m, sa1, { ip: IPA });
    expect(res.status).toBe(200);
    expect(await storedHash(w, sa1.account.id)).toBe(oldHash);
    expect(await w.auditCounts()).toEqual(counts);
    const lines = eventsOf(m, 'staff_password_rehash_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: sa1.account.id,
      ip: IPA,
      requestId: res.headers['x-request-id'],
      errorName: 'Error',
    });
    expectNoSecret(m.logs.text, [sa1.password, oldHash]);

    // A failed audit write of the rehash is also a failed rehash, not a failed login.
    const m2 = await w.m();
    const blocked = await withBlockedAudit(w, 'staff.password_rehash', () =>
      w.step1(m2, sa1, { ip: IPB }),
    );
    expect(blocked.res.status).toBe(200);
    expect(eventsOf(m2, 'staff_password_rehash_failed')).toHaveLength(1);
    expect(await storedHash(w, sa1.account.id)).toBe(oldHash);
  });
});
