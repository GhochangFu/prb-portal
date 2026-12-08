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
  Q4,
  SESSION,
  STAFF_COOKIE,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  setCookiesOf,
  staffSessionKeys,
  expectActor,
  useStaffWorld,
  withBlockedAudit,
  type Server,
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
    expect(await w.auditEvents('staff.login_locked')).toHaveLength(1);
    // Each refusal counts as a failure: the 6th try is locked.
    expectError((await w.step1(m, vo1)).res, 429, 'too_many_requests');
    expect(await w.auditEvents('staff.login')).toEqual([]);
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
    expect(await w.keys('staff:try:*')).toEqual([]);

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

  it('TC-R1-07-21 5 wrong passwords lock the account for 900 s', async () => {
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
    expect(locked[0]).toMatchObject({ emailMasked: 'sa***@prb.example.test' });
    expectNoSecret(m.logs.text, [Q1, Q2]);

    w.at(5);
    const early = (await w.step1(m, sa1)).res;
    expectError(early, 429, 'too_many_requests');
    expect(early.headers['retry-after']).toBe('899');
    expect(calls.verify).toBe(5);
    w.at(903);
    const late = (await w.step1(m, sa1)).res;
    expectError(late, 429, 'too_many_requests');
    expect(late.headers['retry-after']).toBe('1');
    w.at(904);
    const { res, pending } = await w.step1(m, sa1);
    expect(res.status).toBe(200);
    expect(pending).toBeDefined();
    // After the 200, the count of failures is 0.
    expect(await w.keys('staff:try:pw:*')).toEqual([]);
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
    expect(locked[0]?.new_value).toStrictEqual({ emailMasked: 'sa***@prb.example.test' });
    // An e-mail with no account: the lock event has no actor and only the masked e-mail.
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
    expect(lockedUnknown?.new_value).toStrictEqual({ emailMasked: 'no***@prb.example.test' });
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
    expect(await w.keys('staff:try:*')).toEqual([]);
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
