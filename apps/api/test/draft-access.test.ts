// The access checks of the application draft routes (R1-14): each route needs the session of a
// candidate, each change needs the Origin of the portal, the account comes only from the session,
// the routes are only in the candidate group, and an error of a database or of Redis gives 500
// with no detail.
import { randomUUID } from 'node:crypto';
import { APP as APP_LOGIN, driveDb, sqlState, withLogin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import {
  SESSION,
  SESSION_COOKIE,
  eventsOf,
  expectError,
  randomToken,
  type ApiApp,
} from './account-world.js';
import {
  APP,
  P1,
  P4,
  SECTION,
  SVC_E,
  SVC_N,
  T1,
  bodyOf,
  call,
  cand,
  draftRow,
  driveRows,
  expectNothingWritten,
  readDraft,
  saveSection,
  setClock,
  start,
  useDraftWorld,
  withDraft,
  type Cand,
} from './draft-world.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';
const STAFF_COOKIE = '__Host-prb_staff';

// The 3 routes of the draft of wbp_cons_2024: start, read and the save of service (version 2).
function threeRoutes(
  c: ApiApp,
  options: { cookie?: string; headers?: Record<string, string>; origin?: string | null } = {},
): Promise<request.Response>[] {
  return [
    call(c, 'post', APP(DBW), { ...options, body: {} }),
    call(c, 'get', APP(DBW), options),
    call(c, 'put', SECTION(DBW, 'service'), { ...options, body: { version: 2, values: SVC_N } }),
  ];
}

// The session token of the Cookie header text.
function tokenOf(cookie: string): string {
  const token = cookie.split(';')[0]?.split('=')[1];
  if (token === undefined) throw new Error('no token');
  return token;
}

// P1 at T1 with a draft in wbp_cons_2024 and service saved with SVC-N (version 2).
async function savedP1(w: ReturnType<typeof world>, c: ApiApp): Promise<Cand> {
  const p1 = await withDraft(w, c, P1);
  const res = await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N);
  expect(res.status, res.text).toBe(200);
  return p1;
}

function expectUnauthorized(res: request.Response, name: string): void {
  expect(res.status, name).toBe(401);
  expectError(res, 401, 'unauthorized');
  expect(res.headers['cache-control'], name).toBe('no-store');
}

describe('the access checks of the application draft routes', () => {
  it('TC-R1-14-42 each route needs the session of a candidate', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await savedP1(w, c);

    // (e) A session of P1 after "Log out".
    const out = await w.login(c, p1.mobile, p1.password);
    expect((await call(c, 'delete', SESSION, { cookie: out })).status).toBe(204);
    // (g) A session of the staff session store of the admin group.
    const m = await w.m();
    const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false });
    const staffId = randomUUID();
    const staff = await sessions.create(staffId, await sessions.generation(staffId));
    if (staff === undefined) throw new Error('no staff session');

    const callers: [string, Parameters<typeof threeRoutes>[1]][] = [
      ['(a) no cookie', {}],
      ['(b) a short random text', { cookie: `${SESSION_COOKIE}=${randomToken().slice(0, 8)}` }],
      ['(c) a token that Redis does not know', { cookie: `${SESSION_COOKIE}=${randomToken()}` }],
      ['(e) after log out', { cookie: out }],
      ['(f) Authorization: Bearer', { headers: { Authorization: `Bearer ${tokenOf(p1.cookie)}` } }],
      ['(g) the staff session', { cookie: `${STAFF_COOKIE}=${staff.token}` }],
    ];
    await expectNothingWritten(w, async () => {
      for (const [name, options] of callers) {
        for (const res of await Promise.all(threeRoutes(c, options))) {
          expectUnauthorized(res, name);
          expect(res.text).not.toContain('service');
        }
      }
      // (d) The session of P1 after its idle end.
      setClock(w, new Date(Date.parse(T1) + 1801_000).toISOString());
      for (const res of await Promise.all(threeRoutes(c, { cookie: p1.cookie }))) {
        expectUnauthorized(res, '(d) idle');
      }
    });
    expect(await draftRow(w, DBW, p1.id)).toMatchObject({ version: 2 });
  });

  it('TC-R1-14-43 the Origin, the other methods and the admin group', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    await expectNothingWritten(w, async () => {
      // (a) Another Origin: 403 first.
      for (const res of [
        await call(c, 'post', APP(DBW), {
          cookie: p1.cookie,
          body: {},
          origin: 'https://evil.example.test',
        }),
        await call(c, 'put', SECTION(DBW, 'service'), {
          cookie: p1.cookie,
          body: { version: 1, values: SVC_N },
          origin: 'https://evil.example.test',
        }),
      ]) {
        expectError(res, 403, 'forbidden');
      }
      // (b) DELETE and PATCH.
      for (const method of ['delete', 'patch'] as const) {
        expectError(await call(c, method, APP(DBW), { cookie: p1.cookie }), 404, 'not_found');
      }
      // (c) The admin group has no draft route.
      const m = await w.m();
      for (const res of await Promise.all(threeRoutes(m, { cookie: p1.cookie }))) {
        expectError(res, 404, 'not_found');
      }
    });
    // prb_app cannot remove a draft.
    expect(
      await sqlState(
        withLogin(w.pg, APP_LOGIN, driveDb(DBW), (client) =>
          client.query('delete from application_draft'),
        ),
      ),
    ).toBe('42501');
    expect(await draftRow(w, DBW, p1.id)).toMatchObject({ version: 1 });
  });

  it('TC-R1-14-44 a candidate cannot read or save the draft of another candidate', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await savedP1(w, c);
    const p4 = await cand(w, c, P4);

    await expectNothingWritten(w, async () => {
      // (a) and (b)
      expectError(await readDraft(c, p4.cookie, DBW), 404, 'draft_not_found');
      expectError(
        await saveSection(c, p4.cookie, DBW, 'service', 2, SVC_E),
        404,
        'draft_not_found',
      );
      // (c) An account ID in the query and in a header.
      expectError(
        await call(c, 'get', `${APP(DBW)}?accountId=${p1.id}`, { cookie: p4.cookie }),
        404,
        'draft_not_found',
      );
      expectError(
        await call(c, 'get', APP(DBW), { cookie: p4.cookie, headers: { 'X-Account-Id': p1.id } }),
        404,
        'draft_not_found',
      );
    });
    expect(await draftRow(w, DBW, p1.id)).toMatchObject({ version: 2 });
    expect((await draftRow(w, DBW, p1.id))?.field_values).toMatchObject({ service_group: 'N' });

    // (d) and (e)
    const d = await start(c, p4.cookie, DBW);
    expect(d.status, d.text).toBe(201);
    const e = await readDraft(c, p4.cookie, DBW);
    expect(e.status, e.text).toBe(200);
    const values = bodyOf(e).values as Record<string, unknown>;
    expect(values.birth_date).toBe('1998-06-15');
    expect(values).not.toHaveProperty('service_group');
    expect(await driveRows(w, DBW, 'application_draft')).toHaveLength(2);
  });

  it('TC-R1-14-46 a drive database that is down gives 503; another error of a database or of Redis gives 500 with no detail', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await savedP1(w, c);
    const both = (app: ApiApp): Promise<request.Response>[] => [
      call(app, 'put', SECTION(DBW, 'service'), {
        cookie: p1.cookie,
        body: { version: 2, values: SVC_N },
      }),
      call(app, 'get', APP(DBW), { cookie: p1.cookie }),
    ];
    const forbidden = ['select', 'MONDAL', '1995-06-15', 'service_group', 'Constable', '"N"'];
    const failed = async (app: ApiApp): Promise<void> => {
      for (const res of await Promise.all(both(app))) {
        expectError(res, 500, 'internal_error');
        const lines = eventsOf(app, 'application_draft_failed').filter(
          (line) => line.requestId === res.headers['x-request-id'],
        );
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatchObject({ accountId: p1.id, driveCode: DBW });
        expect(typeof lines[0]?.errorName).toBe('string');
        expect(lines[0]?.errorCode).toEqual(expect.any(String));
        const line = JSON.stringify(lines[0]);
        for (const part of forbidden) {
          expect(res.text).not.toContain(part);
          expect(line).not.toContain(part);
        }
      }
    };

    // (a) The drive database is not reachable: its registry row has a closed port (a new app).
    // Review nit 1: a coded 503 drive_unavailable, and 1 log line with no address.
    const unavailable = async (app: ApiApp): Promise<void> => {
      for (const res of await Promise.all(both(app))) {
        expectError(res, 503, 'drive_unavailable');
        const lines = eventsOf(app, 'application_draft_unavailable').filter(
          (line) => line.requestId === res.headers['x-request-id'],
        );
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatchObject({ accountId: p1.id, driveCode: DBW });
        const line = JSON.stringify(lines[0]);
        for (const part of [...forbidden, '127.0.0.1', 'localhost', 'password', 'port']) {
          expect(res.text).not.toContain(part);
          expect(line).not.toContain(part);
        }
        expect(eventsOf(app, 'application_draft_failed')).toHaveLength(0);
      }
    };
    const port = await w.central(
      async (client) =>
        (
          await client.query<{ port: number }>(
            "select port from drive_database where drive_code = 'wbp_cons_2024'",
          )
        ).rows[0]?.port,
    );
    await w.pg.guardOff('prb_central', (client) =>
      client.query("update public.drive_database set port = 1 where drive_code = 'wbp_cons_2024'"),
    );
    try {
      const fresh = await w.c();
      await unavailable(fresh);
    } finally {
      await w.pg.guardOff('prb_central', (client) =>
        client.query(
          "update public.drive_database set port = $1 where drive_code = 'wbp_cons_2024'",
          [port],
        ),
      );
    }

    // (b) prb_app cannot read the registry of the drives in the central database.
    await w.central((client) => client.query('revoke select on drive_database from prb_app'));
    try {
      await failed(c);
    } finally {
      await w.central((client) => client.query('grant select on drive_database to prb_app'));
    }

    // (b) The central database refuses each connection of prb_app. The login guard cannot read the
    // staff lock of the account (R1-116), so it stops the request before the handler.
    await w.central(async (client) => {
      await client.query('revoke connect on database prb_central from prb_app');
      await client.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where usename = 'prb_app' and datname = 'prb_central'",
      );
    });
    try {
      for (const res of await Promise.all(both(c))) {
        expectError(res, 500, 'internal_error');
        const lines = eventsOf(c, 'session_check_failed').filter(
          (line) => line.requestId === res.headers['x-request-id'],
        );
        expect(lines).toHaveLength(1);
        expect(typeof lines[0]?.errorName).toBe('string');
        const line = JSON.stringify(lines[0]);
        for (const part of [...forbidden, p1.cookie]) {
          expect(res.text).not.toContain(part);
          expect(line).not.toContain(part);
        }
      }
    } finally {
      await w.central((client) => client.query('grant connect on database prb_central to prb_app'));
    }

    // (c) Redis is stopped.
    await expectNothingWritten(w, async () => {
      const before = eventsOf(c, 'session_check_failed').length;
      await w.ra.stopServer();
      try {
        for (const res of await Promise.all(both(c))) {
          expectError(res, 500, 'internal_error');
        }
        expect(eventsOf(c, 'session_check_failed')).toHaveLength(before + 2);
      } finally {
        await w.ra.startServer();
      }
    });
    expect(await draftRow(w, DBW, p1.id)).toMatchObject({ version: 2 });
  });
});
