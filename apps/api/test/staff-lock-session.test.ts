// The staff lock ends the access of the candidate (R1-116, rule 3): the database is the authority. A
// session or a trust from before the lock or the unlock does not work, also when Redis keeps it, and
// no route works when the state of the account is not known.
import { UnauthorizedException } from '@nestjs/common';
import type express from 'express';
import { pino } from 'pino';
import type request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT,
  P1,
  P2,
  SESSION,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionKeys,
  useAccountWorld,
  type ApiApp,
} from './account-world.js';
import { AccountController } from '../src/account/account.controller.js';
import { attachSession, sessionAccountOf } from '../src/account/request.js';
import { PASSWORD } from './account-flows.js';
import { loginOn, jar, lock as loginLock } from './login-trust-world.js';
import { ipn, runtimeOf } from './login-lock-world.js';
import {
  completeReset,
  forcedSession,
  resetToken,
  rowOf,
  useStaffLocks,
} from './staff-lock-world.js';
import { proxyOf } from './tcp-proxy.js';

const world = useAccountWorld();
const locks = useStaffLocks();
const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const A1 = '9876500001';
const A2 = '9876500002';
const TRUST = /^login:trust:[0-9a-f]{64}$/;

const read = (c: ApiApp, cookie: string): Promise<request.Response> =>
  c.send('get', ACCOUNT, { cookie });

describe('the staff lock ends the access', () => {
  it('TC-R1-116-17 the first request with an old cookie ends each session and trust of the account', async () => {
    const w = world();
    w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' });
    const a1 = await w.seedA1();
    await w.seedA2();
    const c = await w.c();
    const one = await w.login(c, A1, P1);
    const two = await w.login(c, A1, P1);
    const other = jar();
    expect((await loginOn(c, other, A2, P2, ipn(1))).status).toBe(200);
    expect(await sessionKeys(w)).not.toHaveLength(0);

    w.at(10);
    await locks.lock(w, a1.id);
    expectError(await read(c, one), 401, 'unauthorized');
    // Only the session set and the session of A2, and its trust, are there.
    expect((await w.keys('login:trust:*')).filter((key) => TRUST.test(key))).toHaveLength(1);
    expect((await w.keys('sess:*')).filter((key) => /^sess:[0-9a-f]{64}$/.test(key))).toHaveLength(
      1,
    );
    expectError(await read(c, two), 401, 'unauthorized');
    expectError(await read(c, one), 401, 'unauthorized');
    expect((await read(c, other.header() ?? '')).status).toBe(200);
    // The trust of A2 passes a login lock.
    await loginLock(c, w, A2, { at: 20, password: P1 });
    expect((await loginOn(c, other, A2, P2, ipn(90))).status).toBe(200);
  });

  it('TC-R1-116-18, TC-R1-116-19 the old sessions and the old trust do not work when Redis keeps them, also after the unlock', async () => {
    const w = world();
    w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' });
    const a1 = await w.seedA1();
    const c = await w.c();
    const device = jar();
    expect((await loginOn(c, device, A1, P1, ipn(1))).status).toBe(200);
    const one = device.header() ?? '';
    const two = await w.login(c, A1, P1);
    const runtime = runtimeOf(c);
    vi.spyOn(runtime.sessions, 'endAll').mockRejectedValue(new Error('no redis A1'));
    vi.spyOn(runtime.loginTrust, 'revokeAll').mockRejectedValue(new Error('no redis A1'));
    const kept = await sessionKeys(w);

    await locks.lock(w, a1.id);
    for (const cookie of [one, two]) expectError(await read(c, cookie), 401, 'unauthorized');
    expect(await sessionKeys(w)).toEqual(kept);
    const lines = eventsOf(c, 'account_access_end_failed');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ accountId: a1.id, errorName: 'Error' });
    expectNoSecret(c.logs.text, ['no redis A1', a1.name, a1.mobile]);

    w.at(60);
    await locks.unlock(w, a1.id);
    for (const cookie of [one, two]) expectError(await read(c, cookie), 401, 'unauthorized');
    // The old trust does not pass the login lock of R1-46, also with the right old password.
    await loginLock(c, w, A1, { at: 61 });
    const res = await loginOn(c, device, A1, P1, ipn(90));
    expectError(res, 429, 'too_many_requests');
    expect(eventsOf(c, 'login_lock_trusted')).toEqual([]);
  });

  it('TC-R1-116-19 (clock) a session from a clock that is ahead does not work after the unlock, before the new password', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    // The candidate group is 100 seconds ahead of the admin group.
    w.at(100);
    const cookie = await w.login(c, A1, P1);
    w.at(10);
    await locks.lock(w, a1.id);
    w.at(20);
    await locks.unlock(w, a1.id);
    const row = await rowOf(w, a1.id);
    const change = await c.send('put', PASSWORD, {
      cookie,
      body: { currentPassword: P1, newPassword: P2 },
    });
    expectError(change, 401, 'unauthorized');
    expectError(await read(c, await forcedSession(c, a1.id)), 401, 'unauthorized');
    expect(await rowOf(w, a1.id)).toEqual(row);
    expect((await completeReset(c, A1, await resetToken(w, A1), P2)).status).toBe(204);
    w.at(30);
    expect((await read(c, await w.login(c, A1, P2))).status).toBe(200);
  });

  it('TC-R1-116-19 (reads) a lock and an unlock between the check of the session and the read of the account give 401', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    w.at(1);
    const { db, sessions } = runtimeOf(c);
    const token = (await forcedSession(c, a1.id)).split('=')[1] ?? '';
    const record = await sessions.use(token, { touch: false });
    if (record === undefined) throw new Error('no session');
    // LoginGuard found the session, and then the lock and the unlock commit.
    const req = { headers: {} } as express.Request;
    attachSession(req, token, record);
    const runtime = runtimeOf(c);
    const controller = new AccountController(runtime, pino({ enabled: false }));
    expect((await sessionAccountOf({ db, sessions }, req)).account.id).toBe(a1.id);
    expect((await controller.account(req)).mobile).toBe(A1);
    await locks.lock(w, a1.id);
    await expect(controller.account(req)).rejects.toThrow(UnauthorizedException);
    await expect(sessionAccountOf({ db, sessions }, req)).rejects.toThrow(UnauthorizedException);
    await locks.unlock(w, a1.id);
    await expect(controller.account(req)).rejects.toThrow(UnauthorizedException);
    await expect(sessionAccountOf({ db, sessions }, req)).rejects.toThrow(UnauthorizedException);
  });

  it('TC-R1-116-23 PostgreSQL does not answer: no route works, and the same session works after the repair', async () => {
    const w = world();
    await w.seedA2();
    const direct = w.pg.appUrl;
    const proxy = await proxyOf(direct, closers);
    Object.assign(w.pg, { appUrl: proxy.url });
    let c: ApiApp;
    try {
      c = await w.c();
    } finally {
      Object.assign(w.pg, { appUrl: direct });
    }
    const cookie = await w.login(c, A2, P2);
    await proxy.stop();
    const section = '/candidate/v1/drives/kpsi26/application/sections/personal';
    for (const res of [
      await c.send('get', SESSION, { cookie }),
      await c.send('put', section, { cookie, body: { version: 1, values: {} } }),
    ]) {
      expectError(res, 500, 'internal_error');
    }
    const lines = eventsOf(c, 'session_check_failed');
    expect(lines).toHaveLength(2);
    expectNoSecret(c.logs.text, [cookie.split('=')[1] ?? '']);
    await proxy.start();
    await expect
      .poll(async () => (await c.send('get', SESSION, { cookie })).status, {
        timeout: 30_000,
        interval: 200,
      })
      .toBe(200);
  });
});
