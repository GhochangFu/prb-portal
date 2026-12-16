// R1-68 (design §10, §14, §16, §17.1; owner log rule): the access to the 3 hold routes of the
// admin group (a staff session with the second factor and hold.decide for the drive of the path),
// no row for a refused request, 500 with no detail for a database error, error answers with only
// error and requestId, and no candidate value and no reason in a log line.
import { randomUUID } from 'node:crypto';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import { driveEvents } from './submit-world.js';
import {
  ACCOUNTS,
  HOLDS,
  RB,
  RD,
  Z0,
  hd,
  hg,
  hl,
  plain,
  t1,
  useHoldWorld,
  type HoldWorld,
  type Row,
} from './hold-world.js';
import type { StaffApiApp } from './duplicate-world.js';
import {
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SESSION,
  STAFF_COOKIE,
  records,
  tokenIn,
  type SendOptions,
} from './staff-world.js';

const world = useHoldWorld();

function ok(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
}

function refused(res: request.Response, status: number, error: string): void {
  expect(res.status, res.text).toBe(status);
  expect((res.body as { error: string }).error).toBe(error);
  plain(res);
}

// ALL3: HL(d), HG(d, h2) and HD(d, h2, { decision: 'release', reason: RD }) with the options.
async function all3(
  m: StaffApiApp,
  h2: string,
  options: SendOptions = {},
): Promise<request.Response[]> {
  return [
    await hl(m, Z0, options),
    await hg(m, Z0, h2, options),
    await hd(m, Z0, h2, { decision: 'release', reason: RD }, options),
  ];
}

// A staff session in the session store, with no login (VO1: its role has no login in M).
async function storeSession(m: StaffApiApp, accountId: string): Promise<string> {
  const { sessions } = m.runtime();
  const made = await sessions.create(accountId, await sessions.generation(accountId));
  if (made === undefined) throw new Error('no session');
  return `${STAFF_COOKIE}=${made.token}`;
}

// The rows of application and application_hold of Z0.
async function rows(w: HoldWorld): Promise<{ applications: Row[]; holds: Row[] }> {
  const applications = await withAdmin(w.pg, driveDb(Z0), async (c) => {
    const result = await c.query<Row>('select * from public.application order by id');
    return result.rows;
  });
  return { applications, holds: await w.holds() };
}

describe('the access to the hold routes', () => {
  it('TC-R1-68-47 no route answers without a staff session', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    const holdBefore = await w.holdOf(a2);
    const { m, seeded } = await w.seedStaff('PA1');
    const step1 = await m.send('post', SESSION, {
      body: { email: seeded.account.email, password: seeded.password },
    });
    expect(step1.status).toBe(200);
    const token = tokenIn(step1, PENDING_SET_COOKIE);
    if (token === undefined) throw new Error('no pending cookie');
    const c = await w.capp();
    const candidateCookie = await w.login(c, a2.mobile, a2.password);

    const secret = [
      ...Object.values(ACCOUNTS).map((account) => account.name),
      await w.reg(a1),
      await w.reg(a2),
      'TN24',
    ];
    const answers = [
      ...(await all3(m, h2)),
      ...(await all3(m, h2, { cookie: `${STAFF_COOKIE}=abc` })),
      ...(await all3(m, h2, { cookie: `${PENDING_COOKIE}=${token}` })),
      ...(await all3(m, h2, { cookie: candidateCookie })),
    ];
    expect(answers).toHaveLength(12);
    for (const res of answers) {
      refused(res, 401, 'unauthorized');
      for (const word of secret) expect(res.text).not.toContain(word);
    }
    // (e) the 3 paths on the candidate group.
    for (const res of [
      await c.send('get', HOLDS(Z0), { cookie: candidateCookie }),
      await c.send('get', `${HOLDS(Z0)}/${h2}`, { cookie: candidateCookie }),
      await c.send('post', `${HOLDS(Z0)}/${h2}/decision`, {
        cookie: candidateCookie,
        body: { decision: 'release', reason: RD },
      }),
    ]) {
      expect(res.status, res.text).toBe(404);
      for (const word of secret) expect(res.text).not.toContain(word);
    }
    expect(await w.holdOf(a2)).toEqual(holdBefore);
  });

  it('TC-R1-68-48 a staff member without hold.decide gets 403', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    const holdBefore = await w.holdOf(a2);
    for (const name of ['PU4', 'PU1', 'PU5'] as const) {
      const { m, cookie } = await w.staff(name);
      for (const res of await all3(m, h2, { cookie })) {
        refused(res, 403, 'forbidden');
        expect(res.text).not.toContain('hold.decide');
      }
    }
    const vo1 = await w.seedStaff('VO1');
    const vo1Cookie = await storeSession(vo1.m, vo1.seeded.account.id);
    for (const res of await all3(vo1.m, h2, { cookie: vo1Cookie })) {
      refused(res, 401, 'unauthorized');
    }
    expect(await w.holdOf(a2)).toEqual(holdBefore);
    expect(await driveEvents(w, Z0, 'application_hold.list_read')).toHaveLength(0);
    expect(await driveEvents(w, Z0, 'application_hold.read')).toHaveLength(0);
  });

  it('TC-R1-68-49 the 3 routes have 1 permission marker, and the guard checks the Origin, the media type and the password rule', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    const holdBefore = await w.holdOf(a2);
    const { m, cookie } = await w.staff('PA1');
    // (a)
    const routes = m.app
      .get(StaffRouteCheck, { strict: false })
      .routes()
      .filter((route) => route.path.startsWith('/admin/v1/drives/:driveCode/holds'));
    expect(routes.map((route) => `${route.method} ${route.path}`).sort()).toStrictEqual([
      'GET /admin/v1/drives/:driveCode/holds',
      'GET /admin/v1/drives/:driveCode/holds/:id',
      'POST /admin/v1/drives/:driveCode/holds/:id/decision',
    ]);
    for (const route of routes) {
      expect(route.isPublic).toBe(false);
      expect(route.access, route.path).toStrictEqual([
        {
          kind: 'permission',
          code: 'hold.decide',
          scope: { kind: 'drive', drive: 'driveCode' },
        },
      ]);
    }
    const body = { decision: 'release', reason: RD };
    // (b), (c)
    refused(
      await hd(m, Z0, h2, body, { cookie, origin: 'https://evil.example.test' }),
      403,
      'forbidden',
    );
    refused(await hd(m, Z0, h2, body, { cookie, origin: null }), 403, 'forbidden');
    // (d)
    refused(
      await hd(m, Z0, h2, JSON.stringify(body), {
        cookie,
        headers: { 'Content-Type': 'text/plain' },
      }),
      415,
      'unsupported_media_type',
    );
    // (e)
    const pa2 = await w.staff('PA2');
    refused(await hd(pa2.m, Z0, h2, body, { cookie: pa2.cookie }), 403, 'password_change_required');
    expect(await w.holdOf(a2)).toEqual(holdBefore);
  });

  it('TC-R1-68-67 a refused request writes no row', async () => {
    const w = world();
    const { h2 } = await w.given();
    const pa1 = await w.staff('PA1');
    const pu4 = await w.staff('PU4');
    const counts = await w.counts(Z0);
    const before = await rows(w);
    const body = { decision: 'release', reason: RD };

    refused(await hd(pa1.m, Z0, randomUUID(), body, { cookie: pa1.cookie }), 404, 'hold_not_found');
    refused(
      await hd(pa1.m, Z0, h2, { decision: 'x', reason: RD }, { cookie: pa1.cookie }),
      400,
      'bad_request',
    );
    refused(
      await hd(pa1.m, Z0, h2, { decision: 'release', reason: '' }, { cookie: pa1.cookie }),
      422,
      'reason_required',
    );
    refused(await hd(pu4.m, Z0, h2, body, { cookie: pu4.cookie }), 403, 'forbidden');
    refused(await hd(pa1.m, Z0, h2, body), 401, 'unauthorized');
    refused(await hd(pa1.m, 'zz99', h2, body, { cookie: pa1.cookie }), 404, 'drive_not_found');

    expect(await w.counts(Z0)).toEqual(counts);
    expect(await rows(w)).toEqual(before);
  });

  it('TC-R1-68-68 a database error gives 500 with no detail and changes nothing', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    const { m, cookie } = await w.staff('PA1');
    const counts = await w.counts(Z0);
    const from = m.logs.lines.length;
    await withAdmin(w.pg, driveDb(Z0), async (c) => {
      await c.query('revoke update on public.application from prb_app');
    });
    try {
      const res = await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie });
      refused(res, 500, 'internal_error');
      expect((await w.holdOf(a2))?.status).toBe('open');
      expect((await w.app(a2))?.state).toBe('held');
      expect(await w.counts(Z0)).toEqual(counts);
      const lines = records(m)
        .slice(from)
        .filter((line) => line.event === 'hold_admin_error');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ driveCode: Z0, requestId: expect.any(String) as unknown });
      const text = JSON.stringify(lines);
      expect(text).not.toContain(RD);
      for (const account of Object.values(ACCOUNTS)) expect(text).not.toContain(account.name);
    } finally {
      await withAdmin(w.pg, driveDb(Z0), async (c) => {
        await c.query('grant update on public.application to prb_app');
      });
    }
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
  });

  it('TC-R1-68-69 each error answer has only error and requestId', async () => {
    const w = world();
    const { h2 } = await w.given();
    const pa1 = await w.staff('PA1');
    const pu4 = await w.staff('PU4');
    const body = { decision: 'release', reason: RD };
    const answers: [request.Response, number][] = [];
    answers.push([await hd(pa1.m, Z0, h2, { decision: 1 }, { cookie: pa1.cookie }), 400]);
    answers.push([await hd(pa1.m, Z0, h2, body), 401]);
    answers.push([await hd(pu4.m, Z0, h2, body, { cookie: pu4.cookie }), 403]);
    answers.push([await hl(pa1.m, 'zz99', { cookie: pa1.cookie }), 404]);
    answers.push([await hg(pa1.m, Z0, randomUUID(), { cookie: pa1.cookie }), 404]);
    answers.push([
      await hd(pa1.m, Z0, h2, JSON.stringify(body), {
        cookie: pa1.cookie,
        headers: { 'Content-Type': 'text/plain' },
      }),
      415,
    ]);
    answers.push([
      await hd(pa1.m, Z0, h2, { decision: 'release', reason: ' ' }, { cookie: pa1.cookie }),
      422,
    ]);
    await withAdmin(w.pg, driveDb(Z0), async (c) => {
      await c.query('revoke update on public.application from prb_app');
    });
    try {
      answers.push([await hd(pa1.m, Z0, h2, body, { cookie: pa1.cookie }), 500]);
    } finally {
      await withAdmin(w.pg, driveDb(Z0), async (c) => {
        await c.query('grant update on public.application to prb_app');
      });
    }
    ok(await hd(pa1.m, Z0, h2, body, { cookie: pa1.cookie }));
    answers.push([await hd(pa1.m, Z0, h2, body, { cookie: pa1.cookie }), 409]);
    for (const [res, status] of answers) {
      expect(res.status, res.text).toBe(status);
      plain(res);
    }
  });

  it('TC-R1-68-70 no log line has a candidate value or a reason', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    // The hold of TC-R1-68-33 (a link holds the later application) and the lift of TC-R1-68-42.
    const a3 = await w.account('A3');
    const a4 = await w.account('A4');
    w.t(120);
    ok(await w.s(a3));
    w.t(180);
    ok(await w.s(a4));
    await w.link(a3, a4);
    const h4 = String((await w.holdOf(a4))?.id);
    expect((await w.holdOf(a4))?.status).toBe('open');
    await w.unlink(a3, a4);
    expect((await w.holdOf(a4))?.status).toBe('lifted');
    // The decisions of TC-R1-68-56, -57 and -59 (d).
    const g1 = await w.seedHold({ heldAt: t1(200) });
    const g2 = await w.seedHold({ heldAt: t1(210) });
    w.t(900);
    const pa1 = await w.staff('PA1');
    const sa1 = await w.staff('SA1');
    ok(await hd(pa1.m, Z0, h2, { decision: 'release', reason: RD }, { cookie: pa1.cookie }));
    ok(await hd(sa1.m, Z0, g1.id, { decision: 'cancel', reason: RD }, { cookie: sa1.cookie }));
    ok(await hd(pa1.m, Z0, g2.id, { decision: 'release', reason: RB }, { cookie: pa1.cookie }));

    const decided = records(pa1.m).filter((line) => line.event === 'hold_decided');
    expect(decided).toHaveLength(3);
    const expected = [
      { holdId: h2, decision: 'release', actorId: pa1.seeded.account.id },
      { holdId: g1.id, decision: 'cancel', actorId: sa1.seeded.account.id },
      { holdId: g2.id, decision: 'release', actorId: pa1.seeded.account.id },
    ];
    decided.forEach((line, n) => {
      expect(line).toMatchObject({
        level: 30,
        driveCode: Z0,
        ...expected[n],
        requestId: expect.any(String) as unknown,
      });
      expect(String(line.holdId)).toBe(String(line.holdId).toLowerCase());
    });
    const worker = w.workerLog.lines.map((line) => line.fields);
    expect(worker.filter((fields) => fields.event === 'application_held')).toContainEqual(
      expect.objectContaining({ driveCode: Z0, holdId: h4, trigger: 'link' }),
    );
    expect(worker.filter((fields) => fields.event === 'application_hold_lifted')).toContainEqual(
      expect.objectContaining({ driveCode: Z0, holdId: h4, trigger: 'link' }),
    );

    const c = await w.capp();
    const forbidden = [
      RD,
      RB,
      ...Object.values(ACCOUNTS).map((account) => account.name),
      'TN24',
      ...(await Promise.all([a1, a2, a3, a4].map((account) => w.reg(account)))),
      g1.held.registrationNo,
      g1.valid.registrationNo,
      ...[a1, a2, a3, a4].map((account) => account.mobile),
      ...[pa1.cookie, sa1.cookie].map((cookie) => cookie.split('=')[1] ?? cookie),
    ];
    const staffAndWorker = `${pa1.m.logs.text}\n${w.workerLog.text()}`;
    for (const word of [...forbidden, a1.id, a3.id, g1.valid.accountId]) {
      expect(staffAndWorker, word).not.toContain(word);
    }
    for (const word of forbidden) expect(c.logs.text, word).not.toContain(word);
    // The hold line of the submit of A2 does not name the account of the valid application.
    const held = records(c).filter((line) => line.event === 'application_held');
    expect(held).toHaveLength(1);
    expect(JSON.stringify(held)).not.toContain(a1.id);
  });
});
