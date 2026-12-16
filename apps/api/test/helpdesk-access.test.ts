// The access to the 3 helpdesk routes (R1-25, design §10, §16): each endpoint checks the login and
// the permission on the server for each request. A caller with no session gets 401; a caller
// without helpdesk.search (also a prb_admin, lead decision L1) gets 403 with no permission name; a
// refused request writes no audit event.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  G,
  L,
  S,
  useHelpdeskWorld,
  type HIds,
  type HelpdeskWorld,
  type StaffApiApp,
} from './helpdesk-world.js';
import {
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SESSION,
  STAFF,
  STAFF_COOKIE,
  expectError,
  tokenIn,
} from './staff-world.js';

const world = useHelpdeskWorld();

// The candidate values and the texts that no refused answer may have.
const SECRET_WORDS = [
  '9876543210',
  'ANANYA',
  'ananya.mondal',
  'KS26000001',
  'WBPRB26R0000001',
  'http',
  'X-Amz-',
  'helpdesk.search',
];

// The 3 requests of TC-R1-25-15 with a cookie and headers.
async function threeRequests(
  m: StaffApiApp,
  ids: HIds,
  cookie: string | undefined,
  headers?: Record<string, string>,
): Promise<request.Response[]> {
  const options = headers === undefined ? {} : { headers };
  return [
    await S(m, cookie, { kind: 'application_no', value: 'KS26000001' }, options),
    await (headers === undefined
      ? G(m, cookie, ids.H1)
      : m.send('get', `/admin/v1/helpdesk/candidates/${ids.H1}`, {
          ...(cookie === undefined ? {} : { cookie }),
          headers,
        })),
    await L(m, cookie, ids.H1, 'kpsi26', 'photo', options),
  ];
}

function expectRefused(responses: request.Response[], status: number, error: string): void {
  for (const res of responses) {
    expectError(res, status, error);
    for (const word of SECRET_WORDS) expect(res.text, word).not.toContain(word);
  }
}

async function world25(): Promise<{ w: HelpdeskWorld; ids: HIds }> {
  const w = world();
  const ids = await w.hw();
  await w.files(ids);
  return { w, ids };
}

describe('the access to the helpdesk routes', () => {
  it('TC-R1-25-15 no session: 401 for the 3 requests, 4 ways', async () => {
    const { w, ids } = await world25();
    const { m, seeded, cookie } = await w.signedIn('SA1');
    const step1 = await m.send('post', SESSION, {
      body: { email: seeded.account.email, password: seeded.password },
    });
    expect(step1.status).toBe(200);
    const pending = tokenIn(step1, PENDING_SET_COOKIE);
    if (pending === undefined) throw new Error('no pending cookie');
    const session = cookie.slice(`${STAFF_COOKIE}=`.length);
    const before = await w.counts();
    expectRefused(await threeRequests(m, ids, undefined), 401, 'unauthorized');
    expectRefused(await threeRequests(m, ids, `${PENDING_COOKIE}=${pending}`), 401, 'unauthorized');
    expectRefused(await threeRequests(m, ids, `${STAFF_COOKIE}=${pending}`), 401, 'unauthorized');
    expectRefused(
      await threeRequests(m, ids, undefined, { Authorization: `Bearer ${session}` }),
      401,
      'unauthorized',
    );
    expect(await w.counts()).toStrictEqual(before);
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-16 PA1, PU4 and PU7 get 403 with no permission name; VO1 has no session (401)', async () => {
    const { w, ids } = await world25();
    const pa1 = await w.signedIn('PA1');
    const m = pa1.m;
    const pu4 = await w.signedIn('PU4', m);
    const pu7 = await w.signedIn('PU7', m);
    // VO1 cannot sign in to the admin group (R1-07): a session made in Redis ends at the guard.
    const vo1 = await w.staff('VO1');
    const { sessions } = m.runtime();
    const made = await sessions.create(vo1.account.id, await sessions.generation(vo1.account.id));
    if (made === undefined) throw new Error('no session');
    const before = await w.counts();
    for (const { cookie } of [pa1, pu4, pu7]) {
      expectRefused(await threeRequests(m, ids, cookie), 403, 'forbidden');
    }
    expectRefused(
      await threeRequests(m, ids, `${STAFF_COOKIE}=${made.token}`),
      401,
      'unauthorized',
    );
    expect(await w.counts()).toStrictEqual(before);
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-17 PA2 must change its password: 403 password_change_required, no event', async () => {
    const { w, ids } = await world25();
    const { m, cookie } = await w.signedIn('PA2');
    const before = await w.counts();
    expectRefused(await threeRequests(m, ids, cookie), 403, 'password_change_required');
    expect(await w.counts()).toStrictEqual(before);
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-18 PA1 gets 403 and writes no event; SA1 gets 200 and writes 3 events', async () => {
    const { w, ids } = await world25();
    const pa1 = await w.signedIn('PA1');
    const m = pa1.m;
    const sa1 = await w.signedIn('SA1', m);
    const requests = (cookie: string) => [
      () => S(m, cookie, { kind: 'mobile', value: '9876543210' }),
      () => G(m, cookie, ids.H1),
      () => L(m, cookie, ids.H1, 'kpsi26', 'photo'),
    ];
    const before = await w.counts();
    for (const send of requests(pa1.cookie)) expectRefused([await send()], 403, 'forbidden');
    expect(await w.counts()).toStrictEqual(before);
    for (const send of requests(sa1.cookie)) {
      const res = await send();
      expect(res.status, res.text).toBe(200);
    }
    const events = await w.helpdeskEvents();
    expect(events.map((row) => row.action)).toEqual([
      'helpdesk.search',
      'helpdesk.candidate_read',
      'helpdesk.file_link_issued',
    ]);
    for (const row of events) {
      expect(row).toMatchObject({ actor_id: sa1.seeded.account.id, actor_role: 'super_admin' });
    }
  });

  it('TC-R1-25-19 a revoked grant counts at the next request: 403 for the 3 requests', async () => {
    const { w, ids } = await world25();
    const pu1 = await w.signedIn('PU1');
    const m = pu1.m;
    const sa1 = await w.signedIn('SA1', m);
    const first = await G(m, pu1.cookie, ids.H1);
    expect(first.status, first.text).toBe(200);
    const grantId = await w.central(async (c) => {
      const result = await c.query<{ id: string }>(
        "select id::text as id from public.staff_permission_grant where account_id = $1 and code = 'helpdesk.search' and revoked_at is null",
        [pu1.seeded.account.id],
      );
      return result.rows[0]?.id ?? '';
    });
    const revoke = await m.send(
      'delete',
      `${STAFF}/${pu1.seeded.account.id}/permissions/${grantId}`,
      { cookie: sa1.cookie, body: { reason: 'The work is done' } },
    );
    expect(revoke.status, revoke.text).toBe(204);
    const events = (await w.helpdeskEvents()).length;
    expectRefused(
      [
        await G(m, pu1.cookie, ids.H1),
        await S(m, pu1.cookie, { kind: 'mobile', value: '9876543210' }),
        await L(m, pu1.cookie, ids.H1, 'kpsi26', 'photo'),
      ],
      403,
      'forbidden',
    );
    const after = await w.helpdeskEvents();
    expect(after).toHaveLength(events);
    expect(after.filter((row) => row.actor_id === pu1.seeded.account.id)).toHaveLength(1);
  });
});
