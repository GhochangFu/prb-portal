// The access to the duplicate queue (R1-26): the read routes need duplicate.read (built-in for
// prb_admin, through a grant of duplicate.check for a prb_user), the decision keeps
// duplicate.check and the unlink keeps duplicate.unlink. The admin group checks each request.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { StaffRouteCheck, routeProblems } from '../src/staff/route-check.js';
import type { Row } from './account-world.js';
import {
  DUPLICATES,
  R1,
  dd,
  dg,
  dl,
  type DuplicateWorld,
  type StaffApiApp,
} from './duplicate-world.js';
import {
  type Fq,
  expectPlainError,
  fq,
  revokeGrants,
  signIn,
  useQueueWorld,
} from './queue-world.js';
import {
  IPA,
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SESSION as STAFF_SESSION,
  STAFF,
  STAFF_COOKIE,
  expectActor,
  tokenIn,
} from './staff-world.js';
import { UL1, linkOf, mustChangePassword, ub } from './unlink-world.js';

const world = useQueueWorld();

// A session of the session store of M (no login route).
async function storeSession(m: StaffApiApp, accountId: string): Promise<string> {
  const { sessions } = m.runtime();
  const made = await sessions.create(accountId, await sessions.generation(accountId));
  if (made === undefined) throw new Error('no session');
  return `${STAFF_COOKIE}=${made.token}`;
}

// DL({ drive: 'kpsi26', olderThanDays: '7' }), DG(Q1), DD(Q1, duplicate R1) and UB(Q7, UL1).
async function all4(
  m: StaffApiApp,
  f: Fq,
  cookie: string | undefined,
  query = '?drive=kpsi26&olderThanDays=7',
): Promise<request.Response[]> {
  const options = cookie === undefined ? {} : { cookie };
  return [
    await dl(m, options, query),
    await dg(m, f.q.Q1, options),
    await dd(m, f.q.Q1, { decision: 'duplicate', reason: R1 }, options),
    await ub(m, f.q.Q7, UL1, options),
  ];
}

// Q1 stays open and the link of Q7 stays active.
async function expectQueueUnchanged(w: DuplicateWorld, f: Fq): Promise<void> {
  const q1 = (await w.entries()).find((row) => row.id === f.q.Q1);
  expect(q1?.status).toBe('open');
  const link = await linkOf(w, f.q.Q7);
  expect(link).toBeDefined();
  const active = await w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select unlinked_at from public.candidate_link where entry_id = $1::uuid',
          [f.q.Q7],
        )
      ).rows[0],
  );
  expect(active?.unlinked_at).toBeNull();
}

// The read events (duplicate.list_read and duplicate.read) of the account.
async function readEvents(w: DuplicateWorld, accountId: string): Promise<Row[]> {
  return [
    ...(await w.auditEvents('duplicate.list_read')),
    ...(await w.auditEvents('duplicate.read')),
  ].filter((row) => row.actor_id === accountId);
}

describe('the access to the duplicate queue', () => {
  it('TC-R1-26-02 each duplicate route has exactly 1 marker, and the route check finds no problem', async () => {
    const w = world();
    const m = await w.admin();

    const all = m.app.get(StaffRouteCheck, { strict: false }).routes();
    const routes = all.filter((route) => route.path.startsWith(DUPLICATES));
    const accessOf = (method: string, path: string): unknown =>
      routes.find((route) => route.method === method && route.path === path)?.access;
    const marker = (code: string): unknown => [
      { kind: 'permission', code, scope: { kind: 'all' } },
    ];

    expect(routes.map((route) => `${route.method} ${route.path}`).sort()).toStrictEqual(
      [
        'GET /admin/v1/duplicates',
        'GET /admin/v1/duplicates/:id',
        'POST /admin/v1/duplicates/:id/decision',
        'POST /admin/v1/duplicates/:id/unlink',
      ].sort(),
    );
    for (const route of routes) {
      expect(route.isPublic, route.path).toBe(false);
      expect(route.access, route.path).toHaveLength(1);
      expect(route.access[0]?.kind, route.path).toBe('permission');
    }
    expect(accessOf('GET', DUPLICATES)).toStrictEqual(marker('duplicate.read'));
    expect(accessOf('GET', `${DUPLICATES}/:id`)).toStrictEqual(marker('duplicate.read'));
    expect(accessOf('POST', `${DUPLICATES}/:id/decision`)).toStrictEqual(marker('duplicate.check'));
    expect(accessOf('POST', `${DUPLICATES}/:id/unlink`)).toStrictEqual(marker('duplicate.unlink'));
    expect(routeProblems(all)).toStrictEqual([]);
  });

  it('TC-R1-26-07 a request with no staff session gets 401 on each duplicate route', async () => {
    const w = world();
    const f = await fq(w);
    const c1 = await w.candidate('C1', { saved: false });
    const pa1 = f.staff.PA1;
    if (pa1 === undefined) throw new Error('no PA1');
    const m = f.m;
    const step1 = await m.send('post', STAFF_SESSION, {
      body: { email: pa1.account.email, password: pa1.password },
    });
    expect(step1.status).toBe(200);
    const token = tokenIn(step1, PENDING_SET_COOKIE);
    if (token === undefined) throw new Error('no pending cookie');
    const before = await w.auditCounts();

    const cases = [
      undefined,
      `${STAFF_COOKIE}=abc`,
      `${PENDING_COOKIE}=${token}`,
      `${STAFF_COOKIE}=${token}`,
      c1.cookie,
    ];
    for (const cookie of cases) {
      for (const res of await all4(m, f, cookie)) {
        expectPlainError(res, 401, 'unauthorized');
        expect(res.text).not.toContain('total');
        expect(res.text).not.toContain('drives');
        for (const one of f.a) {
          expect(res.text).not.toContain(one.account.name);
          expect(res.text).not.toContain(one.account.registrationNo);
        }
      }
    }
    await expectQueueUnchanged(w, f);
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-26-09 a PRB user with the grant and a super admin use the queue, and only the super admin unlinks', async () => {
    const w = world();
    const f = await fq(w);
    const m = f.m;
    const pu4 = await signIn(w, f, 'PU4');
    const sa1 = await signIn(w, f, 'SA1');

    const p = { cookie: pu4.cookie };
    expect((await dl(m, p)).status).toBe(200);
    expect((await dg(m, f.q.Q1, p)).status).toBe(200);
    const pu4Decide = await dd(m, f.q.Q1, { decision: 'duplicate', reason: R1 }, p);
    expect(pu4Decide.status).toBe(200);
    expect((pu4Decide.body as { status: string }).status).toBe('duplicate');
    expectPlainError(await ub(m, f.q.Q7, UL1, p), 403, 'forbidden');
    expect((await linkOf(w, f.q.Q7))?.unlinked_at).toBeNull();

    const s = { cookie: sa1.cookie };
    expect((await dl(m, s)).status).toBe(200);
    expect((await dg(m, f.q.Q2, s)).status).toBe(200);
    const saDecide = await dd(m, f.q.Q2, { decision: 'not_duplicate', reason: R1 }, s);
    expect(saDecide.status).toBe(200);
    expect((saDecide.body as { status: string }).status).toBe('not_duplicate');
    const saUnlink = await ub(m, f.q.Q7, UL1, s);
    expect(saUnlink.status).toBe(200);
    expect((saUnlink.body as { status: string }).status).toBe('not_duplicate');

    const decides = (await w.auditEvents('duplicate.decide')).filter(
      (row) => row.object_id === f.q.Q1 || row.object_id === f.q.Q2,
    );
    expect(decides).toHaveLength(2);
    const q1 = decides.find((row) => row.object_id === f.q.Q1);
    const q2 = decides.find((row) => row.object_id === f.q.Q2);
    if (q1 === undefined || q2 === undefined) throw new Error('no decide event');
    expectActor(q1, pu4.seeded.account, IPA, pu4Decide);
    expectActor(q2, sa1.seeded.account, IPA, saDecide);
    const unlinks = (await w.auditEvents('duplicate.unlink')).filter(
      (row) => row.object_id === f.q.Q7,
    );
    expect(unlinks).toHaveLength(1);
    const [unlink] = unlinks;
    if (unlink === undefined) throw new Error('no unlink event');
    expectActor(unlink, sa1.seeded.account, IPA, saUnlink);
  });

  it('TC-R1-26-10 a caller without the permission gets 403 on each route, a VLE operator 401', async () => {
    const w = world();
    const f = await fq(w);
    const m = f.m;
    const sa1 = await signIn(w, f, 'SA1');
    const pu7 = await w.staff('PU7');
    await revokeGrants(w, m, sa1.cookie, pu7.account.id);
    const cookies = [
      (await signIn(w, f, 'PU1')).cookie,
      (await signIn(w, f, 'PU5')).cookie,
      await w.staffLogin(m, pu7),
    ];
    const vo1 = await w.staff('VO1');
    const vo1Cookie = await storeSession(m, vo1.account.id);
    const before = await w.auditCounts();

    for (const cookie of cookies) {
      for (const res of await all4(m, f, cookie, '')) {
        expectPlainError(res, 403, 'forbidden');
        expect(res.text).not.toContain('duplicate.');
      }
    }
    for (const res of await all4(m, f, vo1Cookie, '')) expect(res.status).toBe(401);
    await expectQueueUnchanged(w, f);
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-26-11 a revoked grant and a changed role stop the next request, also with a cursor', async () => {
    const w = world();
    const f = await fq(w);
    const m = f.m;
    const pu4 = await signIn(w, f, 'PU4');
    const first = await dl(m, { cookie: pu4.cookie }, '?limit=2');
    expect(first.status).toBe(200);
    const cursor = (first.body as { nextCursor: string | null }).nextCursor;
    if (cursor === null) throw new Error('no cursor');
    const pa1 = await signIn(w, f, 'PA1');
    const sa1 = await signIn(w, f, 'SA1');

    await revokeGrants(w, m, sa1.cookie, pu4.seeded.account.id);
    const answers = [
      await dl(m, { cookie: pu4.cookie }, `?limit=2&cursor=${encodeURIComponent(cursor)}`),
      await dg(m, f.q.Q1, { cookie: pu4.cookie }),
      await dd(m, f.q.Q1, { decision: 'duplicate', reason: R1 }, { cookie: pu4.cookie }),
    ];
    const role = await m.send('put', `${STAFF}/${pa1.seeded.account.id}/role`, {
      cookie: sa1.cookie,
      body: { role: 'prb_user', reason: 'New duty' },
    });
    expect(role.status).toBe(200);
    // The open session of PA1 stays (R1-07 ends the sessions only for a change to vle_operator);
    // the next request reads the new role.
    answers.push(
      await dl(m, { cookie: pa1.cookie }),
      await ub(m, f.q.Q7, UL1, { cookie: pa1.cookie }),
    );
    expect(answers).toHaveLength(5);
    for (const res of answers) expectPlainError(res, 403, 'forbidden');
    expect(await readEvents(w, pu4.seeded.account.id)).toHaveLength(1); // the first page only
    expect(await readEvents(w, pa1.seeded.account.id)).toHaveLength(0);
    await expectQueueUnchanged(w, f);
  });

  it('TC-R1-26-12 an account that must change its password gets 403 password_change_required', async () => {
    const w = world();
    const f = await fq(w);
    const m = f.m;
    // PA2: a prb_admin that must change its password (PA1 of the world with the flag).
    const pa2 = f.staff.PA1;
    if (pa2 === undefined) throw new Error('no PA1');
    await mustChangePassword(w, pa2);
    const cookie = await w.staffLogin(m, pa2);
    const before = await readEvents(w, pa2.account.id);

    for (const res of [
      await dl(m, { cookie }),
      await dg(m, f.q.Q1, { cookie }),
      await ub(m, f.q.Q7, UL1, { cookie }),
    ]) {
      expectPlainError(res, 403, 'password_change_required');
    }
    expect(await readEvents(w, pa2.account.id)).toStrictEqual(before);
    await expectQueueUnchanged(w, f);
  });
});
