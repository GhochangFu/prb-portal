// The end of the staff session and its extend (R1-52, design 14 and 16): GET /admin/v1/session
// gives the whole seconds to the earlier of the idle end and the absolute end, and POST
// /admin/v1/session/extend is a real user action that moves the idle end after 1 audit row
// staff.session_extended. A background request (X-Prb-Background: 1, R1-24 Q4) never moves the
// idle end, and an extend is never a background request. END(x) of the test-case file is the
// expiresInSeconds of GET /admin/v1/session with the cookie x and X-Prb-Background: 1.
import { describe, expect, it } from 'vitest';
import { sessionLife } from '../src/staff/session/session-life.js';
import { PH } from './staff-probes.js';
import {
  D1,
  IPA,
  ME,
  PENDING_SET_COOKIE,
  SESSION,
  eventsOf,
  expectActor,
  expectError,
  expectNoSecret,
  records,
  setCookiesOf,
  staffSessionKeys,
  tokenIn,
  useStaffWorld,
  withBlockedAudit,
  type ApiApp,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const EXTEND = `${SESSION}/extend`;
const BACKGROUND = { 'X-Prb-Background': '1' };
const STATISTICS = `/admin/v1/dashboard/drives/${D1}/statistics`;
const ACTION = 'staff.session_extended';

type Response = Awaited<ReturnType<ApiApp['send']>>;

// The blocks of a dumpRedis text (a key line and its value lines), without the keys of the staff
// sessions (staff:sess:*).
function withoutSessions(dump: string): string[] {
  const blocks: string[] = [];
  for (const line of dump.split('\n')) {
    const last = blocks.pop();
    if (last === undefined) blocks.push(line);
    else if (line.startsWith('  ')) blocks.push(`${last}\n${line}`);
    else blocks.push(last, line);
  }
  return blocks.filter((block) => !block.startsWith('staff:sess:'));
}

// END(x): the expiresInSeconds of a background read (no touch).
async function end(m: ApiApp, cookie: string): Promise<number> {
  const res = await m.send('get', SESSION, { cookie, headers: BACKGROUND });
  expect(res.status).toBe(200);
  return (res.body as { expiresInSeconds: number }).expiresInSeconds;
}

function extend(
  m: ApiApp,
  cookie: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return m.send('post', EXTEND, { cookie, body: {}, headers });
}

async function signedIn(
  w: StaffWorld,
): Promise<{ m: ApiApp; cookie: string; pa1: Awaited<ReturnType<StaffWorld['seed']>> }> {
  const pa1 = await w.seed('PA1');
  const m = await w.m();
  const cookie = await w.sessionFor(m, pa1);
  return { m, cookie, pa1 };
}

describe('sessionLife', () => {
  const config = { sessionIdleSeconds: 900, sessionAbsoluteSeconds: 28800 };
  const T = 1_000_000_000_000;
  const at = (seconds: number): Date => new Date(T + seconds * 1000);

  it('TC-R1-52-10 (unit) sessionLife: the earlier end, the tie and the floor', () => {
    const cases: [number, number, number, { expiresInSeconds: number; endsBy: string }][] = [
      // createdAt, lastSeenAt, now (seconds from T)
      [0, 0, 0, { expiresInSeconds: 900, endsBy: 'idle' }],
      [0, 300, 400, { expiresInSeconds: 800, endsBy: 'idle' }],
      [0, 28000, 28000, { expiresInSeconds: 800, endsBy: 'absolute' }],
      // The 2 ends are equal: absolute.
      [0, 27900, 27900, { expiresInSeconds: 900, endsBy: 'absolute' }],
      // 899.5 s gives 899.
      [0, 0, 0.5, { expiresInSeconds: 899, endsBy: 'idle' }],
      // A past end gives 0.
      [0, 0, 1000, { expiresInSeconds: 0, endsBy: 'idle' }],
      [0, 28700, 29000, { expiresInSeconds: 0, endsBy: 'absolute' }],
    ];
    for (const [created, seen, now, expected] of cases) {
      const life = sessionLife(
        { createdAt: T + created * 1000, lastSeenAt: T + seen * 1000 },
        config,
        at(now),
      );
      expect(life, `${String(created)} ${String(seen)} ${String(now)}`).toStrictEqual(expected);
    }
  });
});

describe('the staff session end and extend', () => {
  it('TC-R1-52-10 a background request does not move the idle end', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    const first = await m.send('get', SESSION, { cookie, headers: BACKGROUND });
    expect(first.status).toBe(200);
    expect(first.body).toStrictEqual({ expiresInSeconds: 900, endsBy: 'idle' });
    for (const seconds of [60, 120, 180, 240]) {
      w.at(seconds);
      const res = await m.send('get', STATISTICS, { cookie, headers: BACKGROUND });
      expect(res.status, String(seconds)).toBe(200);
    }
    w.at(300);
    expect(await end(m, cookie)).toBe(600);
    // (changed by the lead review) A read with no header does not move the idle end either.
    w.at(400);
    const read = await m.send('get', SESSION, { cookie });
    expect(read.status).toBe(200);
    expect(read.body).toStrictEqual({ expiresInSeconds: 500, endsBy: 'idle' });
    w.at(400.5);
    expect(await end(m, cookie)).toBe(499);
    w.at(899);
    expect(await end(m, cookie)).toBe(1);
    w.at(900);
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
    expect(await staffSessionKeys(w)).toEqual([]);
  });

  it('TC-R1-52-19 GET /admin/v1/session never moves the idle end, with or without the background header', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    for (const [seconds, headers] of [
      [100, {}],
      [200, BACKGROUND],
      [300, { 'X-Prb-Background': '0' }],
      [400, {}],
    ] as const) {
      w.at(seconds);
      const res = await m.send('get', SESSION, { cookie, headers });
      expect(res.status, String(seconds)).toBe(200);
      expect(res.body, String(seconds)).toStrictEqual({
        expiresInSeconds: 900 - seconds,
        endsBy: 'idle',
      });
    }
    w.at(899);
    expect(await end(m, cookie)).toBe(1);
    w.at(900);
    expectError(await m.send('get', SESSION, { cookie }), 401, 'unauthorized');
  });

  it('TC-R1-52-11 "Stay signed in" extends the session and writes 1 audit row', async () => {
    const w = world();
    const { m, cookie, pa1 } = await signedIn(w);
    const before = await w.auditCounts();
    w.at(800);
    const res = await extend(m, cookie);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ expiresInSeconds: 900, endsBy: 'idle' });
    expect(setCookiesOf(res)).toEqual([]);
    w.at(801);
    expect(await end(m, cookie)).toBe(899);
    w.at(1699);
    expect((await m.send('get', ME, { cookie, headers: BACKGROUND })).status).toBe(200);
    w.at(1700);
    expectError(await m.send('get', ME, { cookie, headers: BACKGROUND }), 401, 'unauthorized');
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    const events = await w.auditEvents(ACTION);
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, pa1.account, IPA, res);
    expect(events[0]).toMatchObject({
      object_type: 'staff_account',
      object_id: pa1.account.id,
      new_value: { expiresInSeconds: 900 },
    });
  });

  it('TC-R1-52-12 the absolute end limits the extend', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    // A normal request each 600 s keeps the session alive.
    for (let seconds = 600; seconds < 28000; seconds += 600) {
      w.at(seconds);
      expect((await m.send('get', ME, { cookie })).status, String(seconds)).toBe(200);
    }
    w.at(28000);
    const a = await extend(m, cookie);
    expect(a.status).toBe(200);
    expect(a.body).toStrictEqual({ expiresInSeconds: 800, endsBy: 'absolute' });
    w.at(28700);
    const b = await extend(m, cookie);
    expect(b.status).toBe(200);
    expect(b.body).toStrictEqual({ expiresInSeconds: 100, endsBy: 'absolute' });
    w.at(28799.999);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
    w.at(28800);
    expectError(await extend(m, cookie), 401, 'unauthorized');
    const events = await w.auditEvents(ACTION);
    expect(events.map((row) => row.new_value)).toEqual([
      { expiresInSeconds: 800 },
      { expiresInSeconds: 100 },
    ]);
  });

  it('TC-R1-52-13 an extend with X-Prb-Background: 1 gives 400 and does not touch', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    const before = await w.auditCounts();
    w.at(600);
    expectError(await extend(m, cookie, BACKGROUND), 400, 'bad_request');
    expect(await w.auditCounts()).toEqual(before);
    expect(await end(m, cookie)).toBe(300);
    w.at(900);
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
  });

  it('TC-R1-52-14 each session route checks the login', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    const vo1 = await w.seed('VO1');
    const vo1Cookie = await w.sessionFor(m, vo1);
    const pu1 = await w.seed('PU1');
    const { pending } = await w.step1(m, pu1);
    if (pending === undefined) throw new Error('no pending cookie');
    const before = await w.auditCounts();
    w.at(100);
    const dump = await w.dump();

    // (a) no cookie, (b) the pending cookie only.
    expectError(await m.send('post', EXTEND, { body: {} }), 401, 'unauthorized');
    expectError(await m.send('post', EXTEND, { body: {}, cookie: pending }), 401, 'unauthorized');
    // (c) another site: 403, and no touch.
    expectError(
      await m.send('post', EXTEND, { body: {}, cookie, origin: 'https://evil.example' }),
      403,
      'forbidden',
    );
    // (f) a body with a key, (g) not JSON.
    expectError(
      await m.send('post', EXTEND, { body: { accountId: vo1.account.id }, cookie }),
      400,
      'bad_request',
    );
    const plain = await m.send('post', EXTEND, {
      cookie,
      headers: { 'Content-Type': 'text/plain' },
      body: 'x',
    });
    expectError(plain, 415, 'unsupported_media_type');
    // (h) the extend route has no GET. (i) the read with no cookie.
    expect((await m.send('get', EXTEND, { cookie })).status).toBe(404);
    expectError(await m.send('get', SESSION), 401, 'unauthorized');
    expect(await w.dump()).toBe(dump);
    expect(await end(m, cookie)).toBe(800);

    // (d) the session of VO1, (e) the session at its idle end.
    expectError(await extend(m, vo1Cookie), 401, 'unauthorized');
    w.at(900);
    expectError(await extend(m, cookie), 401, 'unauthorized');
    expect(await w.auditCounts()).toEqual(before);
    expect(await staffSessionKeys(w)).toEqual([]);
    expect(withoutSessions(await w.dump())).toEqual(withoutSessions(dump));
  });

  it('TC-R1-52-15 the session routes serve an account that must change its password', async () => {
    const w = world();
    const pf1 = await w.seedAccount({
      email: 'pf1@prb.example.test',
      name: 'PRIYA FOUZDAR',
      role: 'prb_user',
      enrolled: true,
      mustChange: true,
      grants: [{ code: 'helpdesk.search', driveCode: D1 }],
    });
    const m = await w.m();
    const cookie = await w.sessionFor(m, pf1);
    const before = await w.auditCounts();
    const read = await m.send('get', SESSION, { cookie });
    expect(read.status).toBe(200);
    expect(read.body).toStrictEqual({ expiresInSeconds: 900, endsBy: 'idle' });
    const res = await extend(m, cookie);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ expiresInSeconds: 900, endsBy: 'idle' });
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    expect(await w.auditEvents(ACTION)).toHaveLength(1);
    expectError(await m.send('get', PH(D1), { cookie }), 403, 'password_change_required');
  });

  it('TC-R1-52-16 2 extends at the same time, then the log out', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const m = await w.m();
    let rows = 0;
    let cookie = '';
    for (let run = 0; run < 20; run += 1) {
      w.at(0);
      await w.redis.flushall();
      cookie = await w.sessionFor(m, pa1);
      w.at(800);
      const answers = await Promise.all([extend(m, cookie), extend(m, cookie)]);
      for (const res of answers) {
        expect(res.status, String(run)).toBe(200);
        expect(res.body).toStrictEqual({ expiresInSeconds: 900, endsBy: 'idle' });
        expect(setCookiesOf(res)).toEqual([]);
      }
      rows += 2;
      expect(await w.auditEvents(ACTION)).toHaveLength(rows);
      expect(await staffSessionKeys(w)).toHaveLength(1);
      expect(await end(m, cookie)).toBe(900);
    }
    expect((await m.send('delete', SESSION, { cookie })).status).toBe(204);
    const before = await w.auditCounts();
    expectError(await extend(m, cookie), 401, 'unauthorized');
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-52-17 a failed audit write does not extend', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    const before = await w.auditCounts();
    w.at(800);
    const failed = await withBlockedAudit(w, ACTION, () => extend(m, cookie));
    expectError(failed, 500, 'internal_error');
    expect(await w.auditCounts()).toEqual(before);
    const lines = eventsOf(m, 'staff_session_extend_failed');
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? {};
    expect(typeof line.errorName).toBe('string');
    expect(line.requestId).toBe(failed.headers['x-request-id']);
    expect(Object.keys(line).filter((key) => /message|stack|err$/i.test(key))).toEqual([]);
    expect(await end(m, cookie)).toBe(100);
    const res = await extend(m, cookie);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ expiresInSeconds: 900, endsBy: 'idle' });
    expect(await w.auditEvents(ACTION)).toHaveLength(1);
  });

  it('TC-R1-52-18 no token in an answer, a log line or an audit row', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const m = await w.m();
    const answers: Response[] = [];
    // The answers of GET /admin/v1/session and of the extend.
    const lives: Response[] = [];
    const keep = (res: Response): Response => {
      answers.push(res);
      return res;
    };
    const life = (res: Response): Response => {
      lives.push(res);
      return keep(res);
    };
    // The login: its Set-Cookie has the pending token and the session token.
    const { res: first, pending } = await w.step1(m, pa1);
    expect(first.status).toBe(200);
    const pendingToken = tokenIn(first, PENDING_SET_COOKIE);
    if (pending === undefined || pendingToken === undefined) throw new Error('no pending cookie');
    const cookie = await w.login(m, pa1);
    const sessionToken = cookie.split('=')[1] ?? '';
    expect(sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // The steps of -10, -11, -13 and -16.
    life(await m.send('get', SESSION, { cookie, headers: BACKGROUND }));
    w.at(60);
    keep(await m.send('get', STATISTICS, { cookie, headers: BACKGROUND }));
    life(await m.send('get', SESSION, { cookie }));
    w.at(600);
    life(await extend(m, cookie));
    life(await extend(m, cookie, BACKGROUND));
    const both = await Promise.all([extend(m, cookie), extend(m, cookie)]);
    both.forEach(life);
    // The keyed hashes of the session keys, before the log out.
    const hashes = (await w.keys('staff:sess:*')).map((key) => key.split(':').pop() ?? '');
    keep(await m.send('delete', SESSION, { cookie }));
    life(await extend(m, cookie));

    const secrets = [sessionToken, pendingToken, pa1.password];
    for (const res of answers) {
      expectNoSecret(res.text, secrets);
      const headers = { ...(res.headers as Record<string, unknown>) };
      delete headers['set-cookie'];
      expectNoSecret(JSON.stringify(headers), secrets);
      expect(setCookiesOf(res).join('\n')).not.toContain(sessionToken);
    }
    const ok = lives.filter((res) => res.status === 200);
    expect(ok).toHaveLength(5);
    for (const res of ok)
      expect(Object.keys(res.body as object)).toEqual(['expiresInSeconds', 'endsBy']);
    expectNoSecret(m.logs.text, [...secrets, ...hashes.filter((hash) => hash.length > 0)]);
    expect(m.logs.text.toLowerCase()).not.toContain('__host-prb_staff=');
    for (const line of records(m)) expect(line).not.toHaveProperty('headers');
    const rows = JSON.stringify(await w.auditEvents());
    expectNoSecret(rows, secrets);
  });
});
