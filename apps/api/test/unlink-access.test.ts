// The access to the unlink route (R1-50): the route of the admin group M needs a staff session
// with the second factor and the permission duplicate.unlink (StaffGuard of R1-07). Only a PRB
// admin and a super admin have this permission. The candidate group has no unlink route.
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import { DUPLICATES, useDuplicateWorld, type StaffApiApp } from './duplicate-world.js';
import {
  IPA,
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SESSION,
  STAFF_COOKIE,
  expectActor,
  expectError,
  tokenIn,
} from './staff-world.js';
import {
  U1,
  UL1,
  at50,
  expectUnchanged,
  linkOf,
  linkedWorld,
  lk,
  mustChangePassword,
  one,
  session,
  ub,
  unlinkEvents,
} from './unlink-world.js';

const world = useDuplicateWorld();

// A session of the session store of M (no login route).
async function storeSession(m: StaffApiApp, accountId: string): Promise<string> {
  const { sessions } = m.runtime();
  const made = await sessions.create(accountId, await sessions.generation(accountId));
  if (made === undefined) throw new Error('no session');
  return `${STAFF_COOKIE}=${made.token}`;
}

describe('the access to the unlink route', () => {
  it('TC-R1-50-07 the unlink route declares the permission duplicate.unlink', async () => {
    const w = world();
    at50(w, 0);
    const m = await w.admin();

    const routes = m.app
      .get(StaffRouteCheck, { strict: false })
      .routes()
      .filter((route) => route.path.startsWith(DUPLICATES));

    expect(routes.map((route) => `${route.method} ${route.path}`).sort()).toStrictEqual(
      [
        'GET /admin/v1/duplicates',
        'GET /admin/v1/duplicates/:id',
        'POST /admin/v1/duplicates/:id/decision',
        'POST /admin/v1/duplicates/:id/unlink',
      ].sort(),
    );
    for (const route of routes) {
      expect(route.isPublic).toBe(false);
      // R1-26: the 2 read routes have duplicate.read.
      const code = route.path.endsWith('/unlink')
        ? 'duplicate.unlink'
        : route.method === 'GET'
          ? 'duplicate.read'
          : 'duplicate.check';
      expect(route.access, route.path).toStrictEqual([
        { kind: 'permission', code, scope: { kind: 'all' } },
      ]);
    }
  });

  it('TC-R1-50-08 an unlink with no staff session gives 401', async () => {
    const w = world();
    const { m, made, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']], []);
    const e12 = await e('C1', 'C2');
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const pa1 = await w.staff('PA1');
    const step1 = await m.send('post', SESSION, {
      body: { email: pa1.account.email, password: pa1.password },
    });
    expect(step1.status).toBe(200);
    const token = tokenIn(step1, PENDING_SET_COOKIE);
    if (token === undefined) throw new Error('no pending cookie');
    const c = await w.c();

    await expectUnchanged(w, async () => {
      const answers = [
        // (a) to (e)
        await ub(m, e12, UL1),
        await ub(m, e12, UL1, { cookie: `${STAFF_COOKIE}=abc` }),
        await ub(m, e12, UL1, { cookie: `${PENDING_COOKIE}=${token}` }),
        await ub(m, e12, UL1, { cookie: `${STAFF_COOKIE}=${token}` }),
        await ub(m, e12, UL1, { cookie: c1.cookie }),
      ];
      for (const res of answers) expectError(res, 401, 'unauthorized');
      // (f)
      const f = await c.send('post', `${DUPLICATES}/${e12}/unlink`, {
        cookie: c1.cookie,
        body: UL1,
      });
      expect(f.status).toBe(404);
      for (const res of [...answers, f]) {
        for (const person of [c1, c2]) {
          expect(res.text).not.toContain(person.account.name);
          expect(res.text).not.toContain(person.account.registrationNo);
        }
      }
    });
  });

  it('TC-R1-50-09 a caller without the permission gets 403', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2'],
      [['C1', 'C2']],
      ['PU1', 'PU5'],
    );
    const e12 = await e('C1', 'C2');
    const cookies = (['PU4', 'PU1', 'PU5'] as const).map((name) => session(sessions, name).cookie);
    const vo1 = await w.staff('VO1');
    const vo1Cookie = await storeSession(m, vo1.account.id);

    await expectUnchanged(w, async () => {
      for (const cookie of cookies) {
        const res = await ub(m, e12, UL1, { cookie });
        expect(res.status).toBe(403);
        expect(res.body).toStrictEqual({
          error: 'forbidden',
          requestId: res.headers['x-request-id'],
        });
        expect(res.text).not.toContain('duplicate.unlink');
      }
      expect((await ub(m, e12, UL1, { cookie: vo1Cookie })).status).toBe(401);
    });
    expect(await lk(w, one(made, 'C1'))).toStrictEqual([one(made, 'C2').account.id]);
  });

  it('TC-R1-50-10 a PRB admin and a super admin can unlink', async () => {
    const w = world();
    const { m, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10'],
      [
        ['C1', 'C2'],
        ['C1', 'C10'],
      ],
      ['PA1', 'SA1'],
    );
    const e12 = await e('C1', 'C2');
    const e110 = await e('C1', 'C10');
    const pa1 = session(sessions, 'PA1');
    const sa1 = session(sessions, 'SA1');
    const grants = await w.central(
      async (c) =>
        (
          await c.query<Row>('select id from public.staff_permission_grant where account_id = $1', [
            pa1.seeded.account.id,
          ])
        ).rows,
    );
    expect(grants).toHaveLength(0);

    const a = await ub(m, e12, UL1, { cookie: pa1.cookie });
    const b = await ub(
      m,
      e110,
      { reasonCode: 'wrong_decision', reason: U1 },
      { cookie: sa1.cookie },
    );

    for (const res of [a, b]) {
      expect(res.status).toBe(200);
      expect((res.body as { status: string }).status).toBe('not_duplicate');
    }
    expect((await linkOf(w, e12))?.unlinked_by).toBe(pa1.seeded.account.id);
    expect(await linkOf(w, e110)).toMatchObject({
      unlinked_by: sa1.seeded.account.id,
      unlink_reason_code: 'wrong_decision',
    });
    const events = await unlinkEvents(w);
    expect(events).toHaveLength(2);
    expectActor(events[0] ?? {}, pa1.seeded.account, IPA, a);
    expectActor(events[1] ?? {}, sa1.seeded.account, IPA, b);
    expect(events.map((row) => row.actor_role)).toStrictEqual(['prb_admin', 'super_admin']);
  });

  it('TC-R1-50-12 the Origin rule, the media type and the first password of an unlink', async () => {
    const w = world();
    const { m, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const pa1 = session(sessions, 'PA1');
    const cookie = pa1.cookie;

    await expectUnchanged(w, async () => {
      // (a), (b)
      expect((await ub(m, e12, UL1, { cookie, origin: 'https://evil.example.test' })).status).toBe(
        403,
      );
      expect((await ub(m, e12, UL1, { cookie, origin: null })).status).toBe(403);
      // (c)
      const text = await ub(m, e12, JSON.stringify(UL1), {
        cookie,
        headers: { 'Content-Type': 'text/plain' },
      });
      expectError(text, 415, 'unsupported_media_type');
      // (d)
      await mustChangePassword(w, pa1.seeded);
      expectError(await ub(m, e12, UL1, { cookie }), 403, 'password_change_required');
    });
  });
});
