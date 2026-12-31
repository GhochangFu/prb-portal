// The session of a candidate (R1-06, design 16, owner answer Q3): the login guard reads only the
// session cookie, the idle end of 1800 s and the absolute end of 28800 s, the log out, and a new
// token at each login. Redis and the log hold no token.
import { createHmac } from 'node:crypto';
import { Controller, Get, Module, Req } from '@nestjs/common';
import type { Request } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AccountRuntime, PasswordHasher } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { sessionUserOf } from '../src/common/session-user.js';
import { StaffSession } from '../src/staff/access.decorators.js';
import {
  CODE_PATTERN,
  CONTACT_CHANGE,
  PASSWORD,
  RESET_COMPLETE,
  OTP_DLT_ID,
  PASSWORD_DLT_ID,
  contactToken,
  sendOf,
} from './account-flows.js';
import { UUID_V4 } from './helpers.js';
import {
  ACCOUNT,
  IPA,
  P1,
  P2,
  P3,
  P4,
  SESSION,
  SESSION_COOKIE,
  SESSION_EXTEND,
  T0,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  randomToken,
  sessionCookiesOf,
  sessionTokenOf,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { REG_COMPLETE, readyDraft } from './registration-helpers.js';

const world = useAccountWorld();

const A1_DATA = {
  registrationNumber: 'WBPRB26R0000001',
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
};

// No @Public(): the login guard must find a session. The route gives the session user.
@Controller('candidate/v1/test-session')
class CandidateEchoController {
  @Get()
  who(@Req() req: Request): unknown {
    return sessionUserOf(req) ?? null;
  }
}

@Module({ controllers: [CandidateEchoController] })
class CandidateEchoModule {}

@Controller('admin/v1/test-session')
class AdminEchoController {
  @StaffSession()
  @Get()
  who(@Req() req: Request): unknown {
    return sessionUserOf(req) ?? null;
  }
}

@Module({ controllers: [AdminEchoController] })
class AdminEchoModule {}

function tokenOfCookie(cookie: string): string {
  return cookie.slice(`${SESSION_COOKIE}=`.length);
}

// The keyed hash of a text, as the session store makes it.
function keyedHash(w: AccountWorld, text: string): string {
  return createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
    .update(text)
    .digest('hex');
}

// The session set sess:acct:<h> and the generation sess:gen:<h> of an account.
function accountKeys(w: AccountWorld, accountId: string): { set: string; generation: string } {
  const h = keyedHash(w, `account:${accountId}`);
  return { set: `sess:acct:${h}`, generation: `sess:gen:${h}` };
}

// The session keys sess:<h> (not the sets and not the generations) with the account ID.
async function sessionsOf(w: AccountWorld, accountId: string): Promise<string[]> {
  const keys = (await w.keys('sess:*')).filter((key) => /^sess:[0-9a-f]{64}$/.test(key));
  const owners = await Promise.all(keys.map((key) => w.redis.hget(key, 'accountId')));
  return keys.filter((_, index) => owners[index] === accountId);
}

// A hasher whose verify runs the race step 1 time, after the inner verify: the login read the
// account (and the session generation) before it and makes the session after it.
function racingVerify(race: {
  step: (() => Promise<void>) | undefined;
}): (inner: PasswordHasher) => PasswordHasher {
  return (inner) => ({
    hash: (password) => inner.hash(password),
    async verify(stored, password) {
      const result = await inner.verify(stored, password);
      const { step } = race;
      if (step !== undefined) {
        race.step = undefined;
        await step();
      }
      return result;
    },
    needsRehash: (stored) => inner.needsRehash(stored),
    dummyHash: inner.dummyHash,
  });
}

// A password_reset verification token of a mobile number from the OTP service of the world
// (`direct`).
async function resetTokenOf(w: AccountWorld, mobile: string): Promise<string> {
  const target = { purpose: 'password_reset', channel: 'sms', recipient: mobile } as const;
  const before = w.fs.sent.length;
  const requested = await w.otpService().requestOtp({ ...target, ip: '198.51.100.9' });
  expect(requested.status).toBe('accepted');
  await w.idle();
  const message = w.fs.sent
    .slice(before)
    .filter((m) => m.to === `+91${mobile}` && m.dltTemplateId === OTP_DLT_ID)
    .at(-1);
  const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
  if (code === undefined) throw new Error('no OTP message for the mobile number');
  const verified = await w.otpService().verifyOtp({ ...target, code, ip: '198.51.100.9' });
  if (!('verified' in verified) || !verified.verified) throw new Error('no verify');
  return verified.verificationToken;
}

// A password_reset verification token of A1.
function resetTokenOfA1(w: AccountWorld): Promise<string> {
  return resetTokenOf(w, '9876500001');
}

// A race step that runs 1 time: the test sets it, and a wrapped call of C runs it and clears it.
interface Race {
  step: (() => Promise<void>) | undefined;
}

async function runRace(race: Race): Promise<void> {
  const { step } = race;
  if (step === undefined) return;
  race.step = undefined;
  await step();
}

function runtimeOf(app: ApiApp): AccountRuntime {
  return app.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
}

// The take of a try of the login limit of C runs the race step after the take: the login read the
// account before it.
function raceAfterTake(app: ApiApp, race: Race): void {
  const { loginLimit } = runtimeOf(app);
  const take = loginLimit.take.bind(loginLimit);
  loginLimit.take = async (...args: Parameters<typeof take>) => {
    const result = await take(...args);
    await runRace(race);
    return result;
  };
}

// The read of the session generation of C runs the race step before the read: the login read the
// account 1 time before it.
function raceBeforeGeneration(app: ApiApp, race: Race): void {
  const { sessions } = runtimeOf(app);
  const generation = sessions.generation.bind(sessions);
  sessions.generation = async (...args: Parameters<typeof generation>) => {
    await runRace(race);
    return generation(...args);
  };
}

// The rotation of the sessions of C runs the race step before the rotation. The test counts the
// calls of endAll.
function raceBeforeRotate(app: ApiApp, race: Race): { endAll: number } {
  const { sessions } = runtimeOf(app);
  const calls = { endAll: 0 };
  const rotate = sessions.rotate.bind(sessions);
  sessions.rotate = async (...args: Parameters<typeof rotate>) => {
    await runRace(race);
    return rotate(...args);
  };
  const endAll = sessions.endAll.bind(sessions);
  sessions.endAll = (...args: Parameters<typeof endAll>) => {
    calls.endAll += 1;
    return endAll(...args);
  };
  return calls;
}

// The Set-Cookie that clears the session cookie.
const CLEAR_SESSION = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

// Waits until Redis has none of the keys (the TTL removed them).
async function untilGone(w: AccountWorld, keys: string[]): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if ((await w.redis.exists(...keys)) === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('the keys are still there');
}

describe('the session', () => {
  it('TC-R1-06-57 each account route needs the session cookie', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c({ modules: [CandidateEchoModule] });
    const k1 = await w.login(c, '9876500001', P1);
    const routes = [ACCOUNT, '/candidate/v1/test-session'];

    for (const path of routes) {
      // (a) no cookie, (b) a random token, (c) a bad value.
      for (const cookie of [
        undefined,
        `${SESSION_COOKIE}=${randomToken()}`,
        `${SESSION_COOKIE}=abc`,
      ]) {
        const res = await c.send('get', path, cookie === undefined ? {} : { cookie });
        expectError(res, 401, 'unauthorized');
      }
      // (e) the token in the header Authorization, with no cookie.
      const bearer = await request(c.server)
        .get(path)
        .set('X-Forwarded-For', IPA)
        .set('User-Agent', UA)
        .set('Authorization', `Bearer ${tokenOfCookie(k1)}`);
      expectError(bearer, 401, 'unauthorized');
    }

    // (d) the cookie K1.
    const who = await c.send('get', '/candidate/v1/test-session', { cookie: k1 });
    expect(who.status).toBe(200);
    expect(who.body).toStrictEqual({ id: a1.id, role: 'candidate' });
    const account = await c.send('get', ACCOUNT, { cookie: k1 });
    expect(account.status).toBe(200);
    expect(account.body).toStrictEqual(A1_DATA);

    for (const path of ['/health', '/candidate/v1/meta']) {
      const res = await c.send('get', path);
      expect(res.status, path).toBe(200);
    }

    // (f) A session of an account that is not there: 401, and the session ends.
    const key = w.sessionKey(tokenOfCookie(k1));
    expect(await w.redis.exists(key)).toBe(1);
    await w.pg.guardOff('prb_central', async (admin) => {
      await admin.query('delete from public.candidate_account where id = $1::uuid', [a1.id]);
    });
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
    expect(await w.redis.exists(key)).toBe(0);
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');

    // (g) The same with a Redis error at the end of the session: the session set of A2 becomes a
    // text (WRONGTYPE). 500, and 1 log line session_end_failed with the name and the code of the
    // error only.
    const a2 = await w.seedA2();
    const k2 = await w.login(c, '9876500002', P2);
    const sessionSet = `sess:acct:${createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
      .update(`account:${a2.id}`)
      .digest('hex')}`;
    await w.redis.set(sessionSet, 'broken');
    await w.pg.guardOff('prb_central', async (admin) => {
      await admin.query('delete from public.candidate_account where id = $1::uuid', [a2.id]);
    });
    const failed = await c.send('get', ACCOUNT, { cookie: k2 });
    expectError(failed, 500, 'internal_error');
    const lines = eventsOf(c, 'session_end_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      errorName: 'ReplyError',
      requestId: failed.headers['x-request-id'],
    });
    expectNoSecret(c.logs.text, ['WRONGTYPE', tokenOfCookie(k2)]);
  });

  it('TC-R1-06-59 a candidate session is not valid in the admin group', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const m = await w.m([AdminEchoModule]);
    const admin = await m.send('get', '/admin/v1/test-session', { cookie: k1 });
    expectError(admin, 401, 'unauthorized');
    const login = await m.send('post', SESSION, { body: { login: '9876500001', password: P1 } });
    expectError(login, 404, 'not_found');
    // K1 is still valid in the candidate group.
    expect((await c.send('get', ACCOUNT, { cookie: k1 })).status).toBe(200);
  });

  it('TC-R1-06-60 the session ends after 1800 s without a request', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    w.at(0);
    const k1 = await w.login(c, '9876500001', P1);
    const key = w.sessionKey(tokenOfCookie(k1));
    w.at(1799);
    expect((await c.send('get', ACCOUNT, { cookie: k1 })).status).toBe(200);
    w.at(3598);
    expect((await c.send('get', ACCOUNT, { cookie: k1 })).status).toBe(200);
    expect(await w.redis.exists(key)).toBe(1);
    w.at(5398);
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
    expect(await w.redis.exists(key)).toBe(0);
    expect(await w.keys('sess:*')).toEqual([]);
  });

  it('TC-R1-06-61 the session ends 28800 s after the login', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    w.at(0);
    const k1 = await w.login(c, '9876500001', P1);
    for (let seconds = 1000; seconds <= 28000; seconds += 1000) {
      w.at(seconds);
      expect((await c.send('get', ACCOUNT, { cookie: k1 })).status, String(seconds)).toBe(200);
    }
    w.at(28799);
    const extend = await c.send('post', SESSION_EXTEND, { cookie: k1 });
    expect(extend.status).toBe(204);
    expect(extend.text).toBe('');
    expect((await c.send('get', ACCOUNT, { cookie: k1 })).status).toBe(200);
    // The idle time is never more than the time to the absolute end.
    const times = await c.send('get', SESSION, { cookie: k1 });
    expect(times.status).toBe(200);
    expect(times.body).toStrictEqual({ idleExpiresInSeconds: 1, absoluteExpiresInSeconds: 1 });
    w.at(28800);
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
  });

  it('TC-R1-06-62 GET /session gives the 2 times and does not extend', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    w.at(0);
    const k1 = await w.login(c, '9876500001', P1);
    w.at(1700);
    const times = await c.send('get', SESSION, { cookie: k1 });
    expect(times.status).toBe(200);
    expect(times.body).toStrictEqual({
      idleExpiresInSeconds: 100,
      absoluteExpiresInSeconds: 27100,
    });
    w.at(1800);
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');

    // A second login at T1 = T0+7200.
    w.at(7200);
    const k2 = await w.login(c, '9876500001', P1);
    w.at(7200 + 1700);
    expect((await c.send('post', SESSION_EXTEND, { cookie: k2 })).status).toBe(204);
    const after = await c.send('get', SESSION, { cookie: k2 });
    expect(after.status).toBe(200);
    expect(after.body).toStrictEqual({
      idleExpiresInSeconds: 1800,
      absoluteExpiresInSeconds: 27100,
    });
  });

  it('TC-R1-06-63 a log out ends 1 session', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    const before = await w.auditCounts();

    const out = await c.send('delete', SESSION, { cookie: k1 });
    expect(out.status).toBe(204);
    // R1-70 (owner decision Q4 = b): the log out also clears the trust cookie.
    expect(setCookiesOf(out)).toEqual([
      `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
      '__Host-prb_trust=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
    ]);
    expectError(await c.send('delete', SESSION, { cookie: k1 }), 401, 'unauthorized');
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
    expect((await c.send('get', ACCOUNT, { cookie: k2 })).status).toBe(200);

    expect(await w.auditCounts()).toEqual(before);
    const lines = eventsOf(c, 'logout');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.accountId).toBe(a1.id);
    expect(lines[0]?.ip).toBe(IPA);
    expect(lines[0]?.requestId).toMatch(UUID_V4);
    expectNoSecret(c.logs.text, [tokenOfCookie(k1), tokenOfCookie(k2)]);
  });

  it('TC-R1-06-64 a login makes a new token, and Redis and the log hold no token', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const v = randomToken();
    const res = await c.send('post', SESSION, {
      body: { login: '9876500001', password: P1 },
      cookie: `${SESSION_COOKIE}=${v}`,
    });
    expect(res.status).toBe(200);
    const token = sessionTokenOf(res);
    expect(token).not.toBe(v);

    const dump = await w.dump();
    expectNoSecret(dump, [token, v]);
    const key = w.sessionKey(token);
    expect(dump).toContain(key);
    expect(await w.redis.hgetall(key)).toStrictEqual({
      accountId: a1.id,
      createdAt: String(T0),
      lastSeenAt: String(T0),
    });
    expect(await w.redis.exists(w.sessionKey(v))).toBe(0);

    expectError(
      await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${v}` }),
      401,
      'unauthorized',
    );
    expect((await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${token}` })).status).toBe(
      200,
    );

    // A login with a valid session cookie ends that session after the new one (ASVS 3.3).
    const again = await c.send('post', SESSION, {
      body: { login: '9876500001', password: P1 },
      cookie: `${SESSION_COOKIE}=${token}`,
    });
    expect(again.status).toBe(200);
    const next = sessionTokenOf(again);
    expect(next).not.toBe(token);
    expect(await w.redis.exists(key)).toBe(0);
    expect(await w.redis.exists(w.sessionKey(next))).toBe(1);
    expectError(
      await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${token}` }),
      401,
      'unauthorized',
    );
    expect((await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${next}` })).status).toBe(
      200,
    );
    expectNoSecret(c.logs.text, [token, next, v, P1]);

    // The old session ends before the log line login_succeeded: when the end fails (the session
    // key of the cookie is a text, WRONGTYPE), the answer is 500 with no cookie, 1 log line
    // session_end_failed, and no log line login_succeeded.
    const u = randomToken();
    await w.redis.set(w.sessionKey(u), 'broken');
    const succeeded = eventsOf(c, 'login_succeeded').length;
    const broken = await c.send('post', SESSION, {
      body: { login: '9876500001', password: P1 },
      cookie: `${SESSION_COOKIE}=${u}`,
    });
    expectError(broken, 500, 'internal_error');
    expect(setCookiesOf(broken).filter((text) => text.startsWith(`${SESSION_COOKIE}=`))).toEqual(
      [],
    );
    expect(eventsOf(c, 'session_end_failed')).toHaveLength(1);
    expect(eventsOf(c, 'login_succeeded')).toHaveLength(succeeded);
    expectNoSecret(c.logs.text, [u, 'WRONGTYPE']);
  });

  it('TC-R1-06-110 the session cookie has the prefix __Host-: Path=/, Secure and no Domain', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const res = await c.send('post', SESSION, { body: { login: '9876500001', password: P1 } });
    expect(res.status).toBe(200);
    // 1 session cookie with the name __Host-prb_session, and no cookie with the name prb_session.
    const cookies = setCookiesOf(res).filter((text) => text.startsWith('__Host-prb_session='));
    expect(cookies).toHaveLength(1);
    expect(setCookiesOf(res).filter((text) => text.startsWith('prb_session='))).toEqual([]);
    const [pair = '', ...attributes] = (cookies[0] ?? '').split(';').map((part) => part.trim());
    expect(attributes).toContain('Path=/');
    expect(attributes).toContain('Secure');
    expect(attributes.filter((attribute) => /^domain=/i.test(attribute))).toEqual([]);

    // The guard reads the cookie __Host-prb_session, not a cookie prb_session with the same token.
    const token = pair.slice('__Host-prb_session='.length);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await c.send('get', ACCOUNT, { cookie: pair })).status).toBe(200);
    expectError(
      await c.send('get', ACCOUNT, { cookie: `prb_session=${token}` }),
      401,
      'unauthorized',
    );

    // The log out clears the cookie with the same name, Path=/ and Secure.
    const out = await c.send('delete', SESSION, { cookie: pair });
    expect(out.status).toBe(204);
    expect(setCookiesOf(out)).toEqual([
      '__Host-prb_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
      '__Host-prb_trust=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
    ]);
  });

  it('TC-R1-06-114 sessions that the TTL ended leave no member in the session set after the next login', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    const ended = [k1, k2].map((cookie) => w.sessionKey(tokenOfCookie(cookie)));
    const { set } = accountKeys(w, a1.id);
    expect((await w.redis.smembers(set)).sort()).toEqual([...ended].sort());

    // The Redis TTL removes the 2 session keys.
    for (const key of ended) expect(await w.redis.pexpire(key, 1)).toBe(1);
    await untilGone(w, ended);

    const k3 = await w.login(c, '9876500001', P1);
    expect(await w.redis.smembers(set)).toEqual([w.sessionKey(tokenOfCookie(k3))]);
    expect((await c.send('get', ACCOUNT, { cookie: k3 })).status).toBe(200);
  });

  it('TC-R1-06-116 a login during a password reset or a password change makes no session', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const race: { step: (() => Promise<void>) | undefined } = { step: undefined };
    const c = await w.c({ hasher: racingVerify(race) });
    const k1 = await w.login(c, '9876500001', P1);
    const token = await resetTokenOfA1(w);
    const { set, generation } = accountKeys(w, a1.id);

    // (a) The reset commits between the read of the login and sessions.create.
    let reset: request.Response | undefined;
    race.step = async () => {
      reset = await c.send('post', RESET_COMPLETE, {
        body: {
          login: '9876500001',
          dateOfBirth: '2003-08-14',
          verificationToken: token,
          newPassword: P3,
        },
      });
    };
    const during = await c.send('post', SESSION, { body: { login: '9876500001', password: P1 } });
    expect(race.step).toBeUndefined();
    expect(reset?.status).toBe(204);
    expectError(during, 401, 'unauthorized');
    expect(sessionCookiesOf(during)).toEqual([]);
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
    expect(await w.redis.smembers(set)).toEqual([]);
    expect(await sessionsOf(w, a1.id)).toEqual([]);
    expect(await w.redis.exists(generation)).toBe(1);

    // (b) A password change (a rotation) between the read of the login and sessions.create.
    const k2 = await w.login(c, '9876500001', P3);
    let changed: request.Response | undefined;
    race.step = async () => {
      changed = await c.send('put', PASSWORD, {
        body: { currentPassword: P3, newPassword: P4 },
        cookie: k2,
      });
    };
    const again = await c.send('post', SESSION, { body: { login: '9876500001', password: P3 } });
    expect(race.step).toBeUndefined();
    expect(changed?.status).toBe(204);
    if (changed === undefined) throw new Error('no change');
    const k2n = `${SESSION_COOKIE}=${sessionTokenOf(changed)}`;
    expectError(again, 401, 'unauthorized');
    expect(sessionCookiesOf(again)).toEqual([]);
    expect(await w.redis.smembers(set)).toEqual([w.sessionKey(tokenOfCookie(k2n))]);
    expect(await sessionsOf(w, a1.id)).toEqual([w.sessionKey(tokenOfCookie(k2n))]);
    expect((await c.send('get', ACCOUNT, { cookie: k2n })).status).toBe(200);
    expectError(await c.send('get', ACCOUNT, { cookie: k2 }), 401, 'unauthorized');
    expectNoSecret(c.logs.text, [P1, P3, P4, token, tokenOfCookie(k1), tokenOfCookie(k2)]);
  });

  it('TC-R1-06-117 registration step 3 ends the session of the request cookie', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k1Key = w.sessionKey(tokenOfCookie(k1));
    const r = await readyDraft(w, c);

    const res = await c.send('post', REG_COMPLETE, {
      body: { registrationId: r, password: P2 },
      cookie: k1,
    });
    expect(res.status).toBe(201);
    expect(sessionCookiesOf(res)).toHaveLength(1);
    const fresh = `${SESSION_COOKIE}=${sessionTokenOf(res)}`;
    expect(fresh).not.toBe(k1);

    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
    expect(await w.redis.exists(k1Key)).toBe(0);
    const mine = await c.send('get', ACCOUNT, { cookie: fresh });
    expect(mine.status).toBe(200);
    expect((mine.body as { registrationNumber: string }).registrationNumber).toBe(
      'WBPRB26R0000002',
    );
    expectNoSecret(c.logs.text, [P1, P2, tokenOfCookie(k1), tokenOfCookie(fresh)]);
  });

  it('TC-R1-06-124 a reset or a change between the read of the account and the read of the generation makes no session', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const race: Race = { step: undefined };
    raceAfterTake(c, race);
    const raceGeneration: Race = { step: undefined };
    raceBeforeGeneration(c, raceGeneration);
    const k1 = await w.login(c, '9876500001', P1);
    const token = await resetTokenOfA1(w);
    const { set, generation } = accountKeys(w, a1.id);

    // (a) The reset commits after the login read the account (and its hash of P1).
    let reset: request.Response | undefined;
    race.step = async () => {
      reset = await c.send('post', RESET_COMPLETE, {
        body: {
          login: '9876500001',
          dateOfBirth: '2003-08-14',
          verificationToken: token,
          newPassword: P3,
        },
      });
    };
    const during = await c.send('post', SESSION, { body: { login: '9876500001', password: P1 } });
    expect(race.step).toBeUndefined();
    expect(reset?.status).toBe(204);
    expectError(during, 401, 'unauthorized');
    expect(sessionCookiesOf(during)).toEqual([]);
    const refused = eventsOf(c, 'login_session_refused');
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ accountId: a1.id });
    expectError(await c.send('get', ACCOUNT, { cookie: k1 }), 401, 'unauthorized');
    expect(await w.redis.smembers(set)).toEqual([]);
    expect(await sessionsOf(w, a1.id)).toEqual([]);

    // (b) A password change (a rotation) commits after the login read the account.
    const k2 = await w.login(c, '9876500001', P3);
    let changed: request.Response | undefined;
    race.step = async () => {
      changed = await c.send('put', PASSWORD, {
        body: { currentPassword: P3, newPassword: P4 },
        cookie: k2,
      });
    };
    const again = await c.send('post', SESSION, { body: { login: '9876500001', password: P3 } });
    expect(race.step).toBeUndefined();
    expect(changed?.status).toBe(204);
    if (changed === undefined) throw new Error('no change');
    const k2n = `${SESSION_COOKIE}=${sessionTokenOf(changed)}`;
    expectError(again, 401, 'unauthorized');
    expect(sessionCookiesOf(again)).toEqual([]);
    expect(await w.redis.smembers(set)).toEqual([w.sessionKey(tokenOfCookie(k2n))]);
    expect(await sessionsOf(w, a1.id)).toEqual([w.sessionKey(tokenOfCookie(k2n))]);
    expect((await c.send('get', ACCOUNT, { cookie: k2n })).status).toBe(200);
    expectError(await c.send('get', ACCOUNT, { cookie: k2 }), 401, 'unauthorized');

    // (c) A reset commits after the first read of the account and before the read of the
    // generation.
    w.at(61);
    const second = await resetTokenOfA1(w);
    let late: request.Response | undefined;
    raceGeneration.step = async () => {
      late = await c.send('post', RESET_COMPLETE, {
        body: {
          login: '9876500001',
          dateOfBirth: '2003-08-14',
          verificationToken: second,
          newPassword: P1,
        },
      });
    };
    const last = await c.send('post', SESSION, { body: { login: '9876500001', password: P4 } });
    expect(raceGeneration.step).toBeUndefined();
    expect(late?.status).toBe(204);
    expectError(last, 401, 'unauthorized');
    expect(sessionCookiesOf(last)).toEqual([]);
    expectError(await c.send('get', ACCOUNT, { cookie: k2n }), 401, 'unauthorized');
    expect(await w.redis.smembers(set)).toEqual([]);
    expect(await sessionsOf(w, a1.id)).toEqual([]);

    // (d) The generation key has no TTL after the reset of (c), and a rotation removes a TTL of
    // an earlier version: the generation never goes back to an earlier value.
    expect(await w.redis.ttl(generation)).toBe(-1);
    await w.redis.expire(generation, 100);
    const k4 = await w.login(c, '9876500001', P1);
    const rotated = await c.send('put', PASSWORD, {
      body: { currentPassword: P1, newPassword: P3 },
      cookie: k4,
    });
    expect(rotated.status).toBe(204);
    expect(await w.redis.ttl(generation)).toBe(-1);
    expectNoSecret(c.logs.text, [
      P1,
      P3,
      P4,
      token,
      second,
      tokenOfCookie(k1),
      tokenOfCookie(k2),
      tokenOfCookie(k2n),
      tokenOfCookie(k4),
    ]);
  });

  it('TC-R1-06-125 a rotation after a reset ended all sessions makes no session, and the answer clears the cookie', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const race: Race = { step: undefined };
    const calls = raceBeforeRotate(c, race);
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    const token = await resetTokenOfA1(w);
    const { set } = accountKeys(w, a1.id);

    // (a) The password change commits; before its rotation the reset commits and ends all
    // sessions.
    let reset: request.Response | undefined;
    race.step = async () => {
      reset = await c.send('post', RESET_COMPLETE, {
        body: {
          login: '9876500001',
          dateOfBirth: '2003-08-14',
          verificationToken: token,
          newPassword: P4,
        },
      });
    };
    const changed = await c.send('put', PASSWORD, {
      body: { currentPassword: P1, newPassword: P3 },
      cookie: k1,
    });
    expect(race.step).toBeUndefined();
    expect(reset?.status).toBe(204);
    expect(changed.status).toBe(204);
    const refused = eventsOf(c, 'session_rotate_refused');
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({
      accountId: a1.id,
      requestId: changed.headers['x-request-id'],
    });
    expect(setCookiesOf(changed)).toEqual([CLEAR_SESSION]);
    expect(calls.endAll).toBe(1);
    expect(eventsOf(c, 'password_changed')).toHaveLength(1);
    expect(eventsOf(c, 'password_change_failed')).toEqual([]);
    for (const cookie of [k1, k2]) {
      expectError(await c.send('get', ACCOUNT, { cookie }), 401, 'unauthorized');
    }
    expect(await w.redis.smembers(set)).toEqual([]);
    expect(await sessionsOf(w, a1.id)).toEqual([]);
    await w.idle();
    // The notice of the reset and the notice of the change.
    expect(w.fs.sent.filter((m) => m.dltTemplateId === PASSWORD_DLT_ID)).toHaveLength(2);

    // (b) A change of mobile commits; before its rotation a reset of the new number commits.
    const k3 = await w.login(c, '9876500001', P4);
    let seconds = 0;
    const tick = () => {
      seconds += 61;
      w.at(seconds);
    };
    const sms = { channel: 'sms', newValue: '9876500003' } as const;
    const oldToken = await contactToken(
      w,
      sendOf(c),
      k3,
      { ...sms, target: 'old', to: '9876500001' },
      tick,
    );
    const newToken = await contactToken(
      w,
      sendOf(c),
      k3,
      { ...sms, target: 'new', to: '9876500003', oldToken },
      tick,
    );
    let resetToken: string | undefined;
    let reset3: request.Response | undefined;
    race.step = async () => {
      tick();
      resetToken = await resetTokenOf(w, '9876500003');
      reset3 = await c.send('post', RESET_COMPLETE, {
        body: {
          login: '9876500003',
          dateOfBirth: '2003-08-14',
          verificationToken: resetToken,
          newPassword: P1,
        },
      });
    };
    const mobile = await c.send('post', CONTACT_CHANGE, {
      body: { channel: 'sms', newValue: '9876500003', oldToken, newToken },
      cookie: k3,
    });
    expect(race.step).toBeUndefined();
    expect(reset3?.status).toBe(204);
    expect(mobile.status).toBe(204);
    const refusedMobile = eventsOf(c, 'session_rotate_refused');
    expect(refusedMobile).toHaveLength(2);
    expect(refusedMobile[1]).toMatchObject({
      accountId: a1.id,
      requestId: mobile.headers['x-request-id'],
    });
    expect(setCookiesOf(mobile)).toEqual([CLEAR_SESSION]);
    expect(calls.endAll).toBe(2);
    expect(eventsOf(c, 'contact_changed')).toHaveLength(1);
    expect(eventsOf(c, 'contact_change_failed')).toEqual([]);
    expectError(await c.send('get', ACCOUNT, { cookie: k3 }), 401, 'unauthorized');
    expect(await w.redis.smembers(set)).toEqual([]);
    expect(await sessionsOf(w, a1.id)).toEqual([]);
    const view = await c.send('get', ACCOUNT, { cookie: await w.login(c, '9876500003', P1) });
    expect((view.body as { mobile: string }).mobile).toBe('9876500003');
    expectNoSecret(c.logs.text, [
      P1,
      P3,
      P4,
      token,
      oldToken,
      newToken,
      resetToken ?? 'no reset token',
      tokenOfCookie(k1),
      tokenOfCookie(k2),
      tokenOfCookie(k3),
    ]);
  });
});
