// The security walks over the routes of the 2 API groups (R1-35, design 16). Each walk reads the
// routes from the running app, so a route that a later item adds is tested with no change here:
// - TC-R1-35-01 and -02: a request that changes data from another site gets 403 (CSRF).
// - TC-R1-35-03: a login that waits for the second factor opens no route of the admin group.
// - TC-R1-35-04: a guess of a reset token or of a registration costs no password hash.
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { isSafeMethod } from '@prb/http';
import { allows } from '@prb/staff';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import { REG_COMPLETE, RESET_COMPLETE } from './account-flows.js';
import {
  ACCOUNT,
  ORIGIN,
  P3,
  SESSION_COOKIE,
  countingHasher,
  randomToken,
  setCookiesOf,
  useAccountWorld,
} from './account-world.js';
import { routesOf } from './helpers.js';
import { completeDraft, readyDraft } from './registration-helpers.js';
import { probeCalls } from './staff-probes.js';
import {
  CONSOLE_ORIGIN,
  D1,
  IPA,
  ME,
  PENDING_COOKIE,
  Q9,
  SECOND_FACTOR,
  STAFF_COOKIE,
  UA,
  code,
  expectError,
  staffRows,
  useStaffWorld,
  type ApiApp,
  type Row,
  type Seeded,
  type Server,
} from './staff-world.js';

const TRIES = 20;
const STAFF_RESET_COMPLETE = '/admin/v1/password-reset/complete';

interface Route {
  name: string; // 'POST /candidate/v1/session'
  method: string; // 'POST'
  path: string; // the path with a value for each path parameter
}

// A value of a good form for a path parameter: a UUID for an ID, 1 for a version, a ready drive for
// a drive code, else a short text. The checks of these tests come before the read of a value.
function valueOf(parameter: string): string {
  if (/^(id|.*(candidate|upload)Id)$/.test(parameter)) return randomUUID();
  if (parameter === 'version') return '1';
  if (/drive/i.test(parameter)) return D1;
  if (parameter === 'list') return 'states';
  return 'a1';
}

function routeOf(name: string): Route {
  const [method = '', pattern = ''] = name.split(' ');
  const path = pattern.replace(/:([A-Za-z0-9_]+)/g, (_, parameter: string) => valueOf(parameter));
  // A path form that this function does not know (a wildcard, an optional part) must not go
  // through the walk with no real value.
  expect(path, name).toMatch(/^\/[A-Za-z0-9/_-]*$/);
  return { name, method, path };
}

// The routes of the app that change data.
function writeRoutesOf(app: INestApplication): Route[] {
  return routesOf(app)
    .map(routeOf)
    .filter((route) => !isSafeMethod(route.method));
}

// A request with an empty JSON body, also for a method that the send of the worlds does not have
// (PATCH). origin null: no header Origin. A GET has no body.
function call(
  server: Server,
  route: Route,
  options: { origin: string | null; cookie: string },
): Promise<request.Response> {
  const agent = request(server);
  const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
  let test = agent[method](route.path)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA)
    .set('Cookie', options.cookie);
  if (options.origin !== null) test = test.set('Origin', options.origin);
  return Promise.resolve(isSafeMethod(route.method) ? test : test.send({}));
}

// The Origins that are not the origin of the site: none, null (a sandboxed frame), another site, 3
// similar hosts, the http scheme and another port.
function foreignOrigins(own: string): (string | null)[] {
  const host = new URL(own).host;
  const parent = host.slice(host.indexOf('.') + 1);
  return [
    null,
    'null',
    'https://evil.example',
    `https://${host}.evil.example`,
    `https://evil-${host}`,
    `https://${parent}`,
    `http://${host}`,
    `https://${host}:8443`,
  ];
}

// The error code of an answer, or undefined.
function errorOf(res: request.Response): unknown {
  return (res.body as { error?: unknown } | undefined)?.error;
}

// The request passed the login check and the Origin check. The handler can still refuse it. It can
// also fail with 500: this process has no settings of the drive databases and of the file store.
function expectPassedGuard(res: request.Response, name: string): void {
  expect(res.status, name).not.toBe(401);
  expect(errorOf(res), name).not.toBe('forbidden');
}

describe('the routes of the candidate group', () => {
  const world = useAccountWorld();

  it('TC-R1-35-01 each route that changes data refuses each Origin that is not the portal', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const { sessions } = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
    const newCookie = async (): Promise<string> => {
      const made = await sessions.create(a1.id, await sessions.generation(a1.id));
      if (made === undefined) throw new Error('no session');
      return `${SESSION_COOKIE}=${made.token}`;
    };
    const accounts = (): Promise<Row[]> =>
      w.central(
        async (client) => (await client.query<Row>('select * from public.candidate_account')).rows,
      );

    const routes = writeRoutesOf(c.app);
    const names = routes.map((route) => route.name);
    // The walk has a public route, a route with a session and a route with a path parameter.
    expect(names).toContain('POST /candidate/v1/session');
    expect(names).toContain('PUT /candidate/v1/profile/personal');
    expect(names).toContain('POST /candidate/v1/drives/:driveCode/application/submit');

    const cookie = await newCookie();
    const rows = await accounts();
    expect(rows).toHaveLength(1);
    const audit = await w.auditCounts();
    const redis = await w.dump();
    expect(redis).toContain('sess:');
    // The clock moves: a request that moved the idle end of the session would change Redis.
    w.at(30);
    for (const route of routes) {
      for (const origin of foreignOrigins(ORIGIN)) {
        const res = await call(c.server, route, { origin, cookie });
        const label = `${route.name} from ${String(origin)}`;
        expect(res.status, label).toBe(403);
        expectError(res, 403, 'forbidden');
        expect(setCookiesOf(res), label).toEqual([]);
      }
      // Redis has the sessions, the limits, the OTP state and the queue of the jobs.
      expect(await w.dump(), route.name).toBe(redis);
    }
    expect(await w.jobPayloads()).toEqual([]);
    expect(await accounts()).toEqual(rows);
    expect(await w.auditCounts()).toEqual(audit);

    // Control: the session is alive, and the same request with the Origin of the portal passes the
    // guard. Each route gets its own session, because a log out ends it.
    expect((await c.send('get', ACCOUNT, { cookie })).status).toBe(200);
    for (const route of routes) {
      const res = await call(c.server, route, { origin: ORIGIN, cookie: await newCookie() });
      expectPassedGuard(res, route.name);
    }
  });

  it('TC-R1-35-04 (a) 20 tries of a reset and of a registration run no password hash', async () => {
    const w = world();
    await w.seedA1();
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });
    const audit = await w.auditCounts();

    for (let i = 0; i < TRIES; i += 1) {
      const reset = await c.send('post', RESET_COMPLETE, {
        body: {
          login: '9876500001',
          dateOfBirth: '2003-08-14',
          verificationToken: randomToken(),
          newPassword: P3,
        },
      });
      expectError(reset, 422, 'verification_invalid');
      const registration = await c.send('post', REG_COMPLETE, {
        body: { registrationId: randomToken(), password: P3 },
      });
      expectError(registration, 422, 'registration_expired');
      expect(setCookiesOf(registration)).toEqual([]);
    }
    expect(calls).toEqual({ hash: 0, verify: 0 });
    expect(await w.auditCounts()).toEqual(audit);

    // Control: the same 2 requests with a real token and a real draft run the hasher and write.
    const verificationToken = await w.tok('password_reset', 'sms', '9876500001', { direct: true });
    const reset = await c.send('post', RESET_COMPLETE, {
      body: { login: '9876500001', dateOfBirth: '2003-08-14', verificationToken, newPassword: P3 },
    });
    expect(reset.status).toBe(204);
    expect(calls.hash).toBe(1);
    const done = await completeDraft(c, await readyDraft(w, c), P3);
    expect(done.status).toBe(201);
    expect(calls.hash).toBe(2);
    expect((await w.auditCounts()).event).toBeGreaterThan(audit.event);
  });
});

describe('the routes of the admin group', () => {
  const world = useStaffWorld();

  // The Cookie header text of a new session and of a new login that waits for the second factor.
  // The first is for the session routes, the second for the steps of the login.
  async function bothCookies(m: ApiApp, seeded: Seeded): Promise<string> {
    const { sessions, pending } = m.runtime();
    const id = seeded.account.id;
    const session = await sessions.create(id, await sessions.generation(id));
    if (session === undefined) throw new Error('no session');
    const waiting = await pending.create(id, await sessions.generation(id));
    return `${STAFF_COOKIE}=${session.token}; ${PENDING_COOKIE}=${waiting.token}`;
  }

  // The account whose role passes the permission of the route: the super admin, or the PRB admin for
  // a permission that a super admin does not have (the approve of a re-check). With the other
  // account, the permission check gives the same 403 as the Origin check, and the walk would prove
  // nothing for the route.
  function accountFor(m: ApiApp, route: Route, accounts: { sa1: Seeded; pa1: Seeded }): Seeded {
    const marker = m.app
      .get(StaffRouteCheck)
      .routes()
      .find((info) => `${info.method} ${info.path}` === route.name)
      ?.access.find((access) => access.kind === 'permission');
    if (marker === undefined) return accounts.sa1;
    const drive = { kind: 'drive', driveCode: D1 } as const;
    return allows('super_admin', [], marker.code, drive) ? accounts.sa1 : accounts.pa1;
  }

  it('TC-R1-35-02 each route that changes data refuses each Origin that is not the console', async () => {
    const w = world();
    const accounts = { sa1: await w.seed('SA1'), pa1: await w.seed('PA1') };
    const { sa1, pa1 } = accounts;
    const m = await w.m();
    const routes = writeRoutesOf(m.app);
    const names = routes.map((route) => route.name);
    // The walk has a public route, a step of the login and a route with a permission.
    expect(names).toContain('POST /admin/v1/session');
    expect(names).toContain('POST /admin/v1/session/second-factor');
    expect(names).toContain('PUT /admin/v1/staff/:id/role');
    expect(names).toContain('POST /admin/v1/candidate-locks/:candidateId/lock');
    expect(names).toContain('POST /admin/v1/candidate-locks/:candidateId/unlock');

    const cookie = await bothCookies(m, sa1);
    const cookiePa1 = await bothCookies(m, pa1);
    const cookieFor = (route: Route): string =>
      accountFor(m, route, accounts) === sa1 ? cookie : cookiePa1;
    const rows = await staffRows(w);
    const audit = await w.auditCounts();
    const redis = await w.dump();
    expect(redis).toContain('staff:sess:');
    // The clock moves: a request that moved the idle end of the session would change Redis.
    w.at(30);
    for (const route of routes) {
      for (const origin of foreignOrigins(CONSOLE_ORIGIN)) {
        const res = await call(m.server, route, { origin, cookie: cookieFor(route) });
        const label = `${route.name} from ${String(origin)}`;
        expect(res.status, label).toBe(403);
        expectError(res, 403, 'forbidden');
        expect(setCookiesOf(res), label).toEqual([]);
      }
      expect(await w.dump(), route.name).toBe(redis);
    }
    expect(probeCalls.PW).toBe(0);
    expect(await staffRows(w)).toEqual(rows);
    expect(await w.auditCounts()).toEqual(audit);

    // Control: the session is alive, and the same request with the Origin of the console passes the
    // guard.
    for (const live of [cookie, cookiePa1]) {
      expect((await m.send('get', ME, { cookie: live })).status).toBe(200);
    }
    for (const route of routes) {
      const res = await call(m.server, route, {
        origin: CONSOLE_ORIGIN,
        cookie: await bothCookies(m, accountFor(m, route, accounts)),
      });
      expectPassedGuard(res, route.name);
    }
    expect(probeCalls.PW).toBe(1);
  });

  it('TC-R1-35-03 a login that waits for the second factor opens no route', async () => {
    const w = world();
    const accounts = { sa1: await w.seed('SA1'), pa1: await w.seed('PA1') };
    const { sa1 } = accounts;
    const m = await w.m();
    const all = m.app.get(StaffRouteCheck).routes();
    // The markers cover each route that the app serves.
    expect(all.map((route) => `${route.method} ${route.path}`).sort()).toEqual(routesOf(m.app));
    const routes = all
      .filter((route) => !route.isPublic && !route.access.some((a) => a.kind === 'pending'))
      .map((route) => routeOf(`${route.method} ${route.path}`));
    const names = routes.map((route) => route.name);
    expect(names).toContain('GET /admin/v1/me');
    expect(names).toContain('GET /admin/v1/staff');
    expect(names).toContain('GET /admin/v1/candidate-locks/:candidateId');
    expect(names).toContain('POST /admin/v1/staff');

    const { pending } = await w.step1(m, sa1);
    if (pending === undefined) throw new Error('no pending cookie');
    const token = pending.slice(PENDING_COOKIE.length + 1);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const audit = await w.auditCounts();
    for (const route of routes) {
      for (const cookie of [pending, `${STAFF_COOKIE}=${token}`]) {
        const res = await call(m.server, route, { origin: CONSOLE_ORIGIN, cookie });
        expect(res.status, route.name).toBe(401);
        expectError(res, 401, 'unauthorized');
      }
    }
    expect(Object.values(probeCalls)).toEqual([0, 0, 0, 0, 0]);
    expect(await w.auditCounts()).toEqual(audit);

    // Control: the pending login is alive (the second factor gives a session), and a session with
    // the second factor passes the guard of each route.
    const secret = sa1.totpSecret;
    if (secret === null) throw new Error('the account has no 2FA');
    const second = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secret, w.step()) },
      cookie: pending,
    });
    expect(second.status).toBe(204);
    for (const route of routes) {
      const cookie = await w.sessionFor(m, accountFor(m, route, accounts));
      const res = await call(m.server, route, { origin: CONSOLE_ORIGIN, cookie });
      expectPassedGuard(res, route.name);
    }
  });

  it('TC-R1-35-04 (b) 20 tries of a staff reset run no password hash', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { hash: 0, verify: 0 };
    const m = await w.m({ hasher: countingHasher(calls) });
    const audit = await w.auditCounts();
    for (let i = 0; i < TRIES; i += 1) {
      const res = await m.send('post', STAFF_RESET_COMPLETE, {
        body: { email: sa1.account.email, verificationToken: randomToken(), newPassword: Q9 },
      });
      expectError(res, 422, 'verification_invalid');
    }
    expect(calls).toEqual({ hash: 0, verify: 0 });
    expect(await w.auditCounts()).toEqual(audit);
    // Control: the hasher of the app counts (the login of the account verifies the password).
    expect((await w.step1(m, sa1)).res.status).toBe(200);
    expect(calls.verify).toBe(1);
  });
});
