// The access to the duplicate routes (R1-08): each route of the admin group M needs a staff
// session with the second factor and the permission duplicate.check (StaffGuard of R1-07). The
// candidate group has no duplicate route.
import { describe, expect, it } from 'vitest';
import {
  DUPLICATES,
  R1,
  all3,
  dd,
  loggedIn,
  useDuplicateWorld,
  type DuplicateWorld,
  type StaffApiApp,
  withE12,
} from './duplicate-world.js';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import {
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SESSION,
  STAFF,
  STAFF_COOKIE,
  expectError,
  tokenIn,
} from './staff-world.js';

const world = useDuplicateWorld();

// "e12 stays open, no link, and the audit counts do not change" after fn.
async function expectNoChange(
  w: DuplicateWorld,
  e12: string,
  fn: () => Promise<void>,
): Promise<void> {
  const before = await w.auditCounts();
  await fn();
  const row = (await w.entries()).find((one) => one.id === e12);
  expect(row?.status).toBe('open');
  expect(await w.links()).toHaveLength(0);
  expect(await w.auditCounts()).toStrictEqual(before);
}

// A session of the session store of M (no login route).
async function storeSession(m: StaffApiApp, accountId: string): Promise<string> {
  const { sessions } = m.runtime();
  const made = await sessions.create(accountId, await sessions.generation(accountId));
  if (made === undefined) throw new Error('no session');
  return `${STAFF_COOKIE}=${made.token}`;
}

describe('the access to the duplicate routes', () => {
  it('TC-R1-08-43 no cookie and a wrong cookie give 401', async () => {
    const w = world();
    const { c1, c2, e12 } = await withE12(w);
    const m = await w.admin();

    await expectNoChange(w, e12, async () => {
      const answers = [
        ...(await all3(m, e12)),
        ...(await all3(m, e12, { cookie: `${STAFF_COOKIE}=abc` })),
      ];
      expect(answers).toHaveLength(6);
      for (const res of answers) {
        expectError(res, 401, 'unauthorized');
        for (const one of [c1, c2]) {
          expect(res.text).not.toContain(one.account.name);
          expect(res.text).not.toContain(one.account.registrationNo);
        }
      }
    });
  });

  it('TC-R1-08-44 a login with no second factor gives 401', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const seeded = await w.staff('PU4');
    const m = await w.admin();
    const step1 = await m.send('post', SESSION, {
      body: { email: seeded.account.email, password: seeded.password },
    });
    expect(step1.status).toBe(200);
    const token = tokenIn(step1, PENDING_SET_COOKIE);
    if (token === undefined) throw new Error('no pending cookie');

    await expectNoChange(w, e12, async () => {
      for (const cookie of [`${PENDING_COOKIE}=${token}`, `${STAFF_COOKIE}=${token}`]) {
        for (const res of await all3(m, e12, { cookie })) expect(res.status).toBe(401);
      }
    });
  });

  it('TC-R1-08-45 an account that must change its password gets 403', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const seeded = await w.staff('PU4', { mustChange: true });
    const m = await w.admin();
    const cookie = await w.staffLogin(m, seeded);

    const answers = await all3(m, e12, { cookie });

    for (const res of answers) expectError(res, 403, 'password_change_required');
    expect((await w.entries())[0]?.status).toBe('open');
  });

  it('TC-R1-08-46 a disabled account has no session', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const { m, seeded, cookie } = await loggedIn(w, 'PU4');
    const sa1 = await loggedIn(w, 'SA1', m);
    const disable = await m.send('post', `${STAFF}/${seeded.account.id}/disable`, {
      cookie: sa1.cookie,
      body: { reason: 'Left the office' },
    });
    expect(disable.status).toBeLessThan(300);

    for (const res of await all3(m, e12, { cookie })) expect(res.status).toBe(401);
    expect((await w.entries())[0]?.status).toBe('open');
  });

  it('TC-R1-08-47 a caller without the permission gets 403', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const m = await w.admin();
    const cookies: string[] = [];
    // R1-26 (Q4 A): PA1 reads the queue, so it is not in this loop (see below).
    for (const name of ['PU1', 'PU5'] as const) {
      cookies.push((await loggedIn(w, name, m)).cookie);
    }
    const vo1 = await w.staff('VO1');
    const vo1Cookie = await storeSession(m, vo1.account.id);

    await expectNoChange(w, e12, async () => {
      for (const cookie of cookies) {
        const answers = await all3(m, e12, { cookie });
        for (const res of answers) {
          expect(res.status).toBe(403);
          expect(res.body).toStrictEqual({
            error: 'forbidden',
            requestId: res.headers['x-request-id'],
          });
          expect(res.text).not.toContain('duplicate.check');
        }
      }
      for (const res of await all3(m, e12, { cookie: vo1Cookie })) expect(res.status).toBe(401);
    });

    // R1-26 (Q4 A): PA1 reads the list and the pair, and cannot decide.
    const pa1 = await loggedIn(w, 'PA1', m);
    const before = await w.auditCounts();
    const [list, pair, decision] = await all3(m, e12, { cookie: pa1.cookie });
    expect(list?.status).toBe(200);
    expect(pair?.status).toBe(200);
    expect(decision?.status).toBe(403);
    expect(decision?.body).toStrictEqual({
      error: 'forbidden',
      requestId: decision?.headers['x-request-id'],
    });
    expect((await w.entries()).find((one) => one.id === e12)?.status).toBe('open');
    expect(await w.links()).toHaveLength(0);
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(2);
    expect(after.change - before.change).toBe(0);
  });

  it('TC-R1-08-48 the Origin rule and the media type of a decision', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');
    const body = { decision: 'duplicate', reason: R1 };

    await expectNoChange(w, e12, async () => {
      expect((await dd(m, e12, body, { cookie, origin: 'https://evil.example.test' })).status).toBe(
        403,
      );
      expect((await dd(m, e12, body, { cookie, origin: null })).status).toBe(403);
      const text = await dd(m, e12, JSON.stringify(body), {
        cookie,
        headers: { 'Content-Type': 'text/plain' },
      });
      expectError(text, 415, 'unsupported_media_type');
    });
  });

  it('TC-R1-08-49 the candidate group has no duplicate route, and a candidate session is no staff session', async () => {
    const w = world();
    const { c1, e12 } = await withE12(w);
    const c3 = await w.candidate('C3');
    const m = await w.admin();
    const c = await w.c();

    const a = await c.send('get', DUPLICATES, { cookie: c1.cookie });
    const b = await all3(m, e12, { cookie: c1.cookie });
    const cc = await c.send('get', '/candidate/v1/duplicates', { cookie: c1.cookie });

    expect(a.status).toBe(404);
    for (const res of b) expect(res.status).toBe(401);
    expect(cc.status).toBe(404);
    for (const res of [a, ...b, cc]) {
      expect(res.text).not.toContain(c3.account.name);
      expect(res.text).not.toContain(c3.account.registrationNo);
    }
  });

  it('TC-R1-08-50 each duplicate route declares the permission', async () => {
    const w = world();
    const m = await w.admin();

    const routes = m.app
      .get(StaffRouteCheck, { strict: false })
      .routes()
      // The unlink route of R1-50 has its own permission (TC-R1-50-07).
      .filter((route) => route.path.startsWith(DUPLICATES) && !route.path.endsWith('/unlink'));

    expect(routes.map((route) => `${route.method} ${route.path}`).sort()).toStrictEqual(
      [
        'GET /admin/v1/duplicates',
        'GET /admin/v1/duplicates/:id',
        'POST /admin/v1/duplicates/:id/decision',
      ].sort(),
    );
    for (const route of routes) {
      expect(route.isPublic).toBe(false);
      // R1-26: the 2 read routes have duplicate.read; the decision keeps duplicate.check.
      const code = route.method === 'GET' ? 'duplicate.read' : 'duplicate.check';
      expect(route.access, route.path).toStrictEqual([
        { kind: 'permission', code, scope: { kind: 'all' } },
      ]);
    }
  });
});
