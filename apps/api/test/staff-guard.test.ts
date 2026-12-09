// The guard of the admin group M (R1-07, design 10 and 16): deny by default; only the cookie
// __Host-prb_staff is a session; the idle end and the absolute end of a session; the role, the
// grants and the scope come from PostgreSQL for each request; a header, a query or a body never
// sets the actor, the role or the scope; GET /admin/v1/me. Each session comes from w.sessionFor
// (the login routes come in a later task).
import { randomBytes } from 'node:crypto';
import { createDriveDatabase } from '@prb/db';
import { describe, expect, it, vi } from 'vitest';
import { PD, PH, PV, PVD, PW, probeCalls } from './staff-probes.js';
import {
  D1,
  D2,
  IPA,
  ME,
  STAFF_COOKIE,
  eventsOf,
  expectActor,
  expectError,
  expectNoSecret,
  staffSessionKeys,
  useStaffWorld,
  type ApiApp,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

// The 6 fields of the answer of GET /admin/v1/me.
function meOf(seeded: Seeded, permissions: unknown[]): Record<string, unknown> {
  const { account } = seeded;
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    passwordMustChange: account.passwordMustChange,
    permissions,
  };
}

// An app of M and a session for each account: 1 Cookie header text for each account.
async function sessions<S extends Seeded[]>(
  w: StaffWorld,
  ...seeded: S
): Promise<{ m: ApiApp; cookies: { [K in keyof S]: string } }> {
  const m = await w.m();
  const cookies: string[] = [];
  for (const one of seeded) cookies.push(await w.sessionFor(m, one));
  return { m, cookies: cookies as { [K in keyof S]: string } };
}

function tokenOf(cookie: string): string {
  return cookie.slice(STAFF_COOKIE.length + 1);
}

describe('the session of the staff guard', () => {
  it('TC-R1-07-47 the idle end of a session is 900 s after the last request', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, sa1);
    w.at(899);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
    w.at(1798);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
    expect(await staffSessionKeys(w)).toHaveLength(1);
    w.at(2698);
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
    expect(await staffSessionKeys(w)).toEqual([]);
  });

  it('TC-R1-07-48 the absolute end is 28800 s after the login', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, sa1);
    for (let seconds = 600; seconds <= 28200; seconds += 600) {
      w.at(seconds);
      expect((await m.send('get', ME, { cookie })).status, String(seconds)).toBe(200);
    }
    w.at(28799);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
    w.at(28800);
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
  });

  it('TC-R1-07-53 only the cookie __Host-prb_staff is a session', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, sa1);
    const runtime = m.runtime();
    await runtime.redis.ping();
    const spy = vi.spyOn(runtime.redis, 'sendCommand');
    expectError(
      await m.send('get', ME, { headers: { Authorization: `Bearer ${tokenOf(cookie)}` } }),
      401,
      'unauthorized',
    );
    expectError(await m.send('get', ME, { cookie: `${STAFF_COOKIE}=abc` }), 401, 'unauthorized');
    const long = randomBytes(33).toString('base64url');
    expect(long).toHaveLength(44);
    expectError(
      await m.send('get', ME, { cookie: `${STAFF_COOKIE}=${long}` }),
      401,
      'unauthorized',
    );
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    // The same token in the cookie is a session.
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
  });

  it('TC-R1-07-54 a Redis error gives 500 with no detail and 1 log line', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, sa1);
    await w.stopRedis();
    const res = await m.send('get', ME, { cookie });
    expectError(res, 500, 'internal_error');
    const lines = eventsOf(m, 'staff_session_check_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      errorName: expect.any(String) as unknown,
      requestId: res.headers['x-request-id'],
    });
    expectNoSecret(m.logs.text, [tokenOf(cookie)]);
  });

  it('TC-R1-07-24 (guard) a req.ip that is not an inet value gives 400 before any work', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, sa1);
    const runtime = m.runtime();
    await runtime.redis.ping();
    const spy = vi.spyOn(runtime.redis, 'sendCommand');
    const before = await w.auditCounts();
    for (const path of [ME, PW]) {
      const res = await m.send(path === PW ? 'post' : 'get', path, {
        cookie,
        ip: "1.2.3.4'; drop table staff_account;--",
      });
      expectError(res, 400, 'bad_request');
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(probeCalls.PW).toBe(0);
    expect(await w.auditCounts()).toEqual(before);
    const rows = await w.central((c) =>
      c.query<{ n: number }>('select count(*)::int as n from public.staff_account'),
    );
    expect(rows.rows[0]?.n).toBe(1);
  });
});

describe('the role, the permission and the scope', () => {
  it('TC-R1-07-57 the role decides: only the super admin passes a staff.manage route', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const pu1 = await w.seed('PU1');
    const vo1 = await w.seed('VO1');
    const {
      m,
      cookies: [cSa1, cPa1, cPu1, cVo1],
    } = await sessions(w, sa1, pa1, pu1, vo1);
    const before = await w.auditCounts();

    for (const cookie of [cPa1, cPu1]) {
      const res = await m.send('post', PW, { cookie });
      expectError(res, 403, 'forbidden');
      expect(res.text).not.toContain('staff.manage');
    }
    // A vle_operator account never has a session in the admin group (design §5.1): the guard ends
    // its sessions and gives 401.
    expectError(await m.send('post', PW, { cookie: cVo1 }), 401, 'unauthorized');
    expect(probeCalls.PW).toBe(0);
    expect(await w.auditCounts()).toEqual(before);

    const res = await m.send('post', PW, { cookie: cSa1 });
    expect(res.status).toBe(200);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    const events = await w.auditEvents('probe.write');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);

    expect((await m.send('get', PD(D1), { cookie: cPa1 })).status).toBe(200);
    expect((await m.send('get', PD(D2), { cookie: cPa1 })).status).toBe(200);
    expect(probeCalls.PD).toBe(2);
  });

  it('TC-R1-07-58 a grant for 1 drive gives 403 for each other drive', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, pu1);
    expect((await m.send('get', PH(D1), { cookie })).status).toBe(200);
    const bodies: unknown[] = [];
    for (const path of [
      PH(D2),
      PH('zz99'),
      PH('KPSI26'),
      PH(encodeURIComponent("kpsi26' OR '1'='1")),
      PD(D1),
    ]) {
      const res = await m.send('get', path, { cookie });
      expectError(res, 403, 'forbidden');
      const { error } = res.body as { error: string };
      bodies.push({ error, keys: Object.keys(res.body as object) });
    }
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    expect(probeCalls.PH).toBe(1);
    expect(probeCalls.PD).toBe(0);
  });

  it('TC-R1-07-59 a grant for 1 board does not give the drive', async () => {
    const w = world();
    const pu2 = await w.seed('PU2');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, pu2);
    expect((await m.send('get', PV(D1, 'B1'), { cookie })).status).toBe(200);
    for (const path of [PV(D1, 'B2'), PV(D2, 'B1'), PVD(D1)]) {
      expectError(await m.send('get', path, { cookie }), 403, 'forbidden');
    }
    expect(probeCalls.PV).toBe(1);
    expect(probeCalls.PVD).toBe(0);
  });

  it('TC-R1-07-60 the built-in sets of prb_admin and super_admin apply to a new drive', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const {
      m,
      cookies: [cSa1, cPa1],
    } = await sessions(w, sa1, pa1);
    await createDriveDatabase({ code: 'wbsi26' }, { url: w.pg.migratorUrl });

    expect((await m.send('get', PD(D1), { cookie: cPa1 })).status).toBe(200);
    expect((await m.send('get', PD(D2), { cookie: cPa1 })).status).toBe(200);
    expect((await m.send('get', PD('wbsi26'), { cookie: cPa1 })).status).toBe(200);
    expectError(await m.send('get', PH(D1), { cookie: cPa1 }), 403, 'forbidden');
    expect((await m.send('get', PH('wbsi26'), { cookie: cSa1 })).status).toBe(200);
    expect((await m.send('get', PV('wbsi26', 'B9'), { cookie: cSa1 })).status).toBe(200);
  });

  it('TC-R1-07-61 a header, a query or a body never sets the actor, the role or the scope', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const {
      m,
      cookies: [cSa1, cPu1],
    } = await sessions(w, sa1, pu1);
    const before = await w.auditCounts();

    const write = await m.send('post', PW, {
      cookie: cPu1,
      headers: {
        'X-Role': 'super_admin',
        'X-Actor-Id': sa1.account.id,
        'X-Permission': 'staff.manage',
      },
      body: { role: 'super_admin', permissions: ['staff.manage'], actorId: sa1.account.id },
    });
    expectError(write, 403, 'forbidden');
    expectError(
      await m.send('get', `${PH(D2)}?driveCode=${D1}`, { cookie: cPu1 }),
      403,
      'forbidden',
    );
    expect(await w.auditCounts()).toEqual(before);

    const res = await m.send('post', PW, {
      cookie: cSa1,
      headers: { 'X-Actor-Id': pu1.account.id, 'X-Role': 'prb_user' },
    });
    expect(res.status).toBe(200);
    const events = await w.auditEvents('probe.write');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(events[0]?.actor_role).toBe('super_admin');
  });

  it('TC-R1-07-63 a direct SQL change of the status or of the role is used at the next request', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const pu1 = await w.seed('PU1');
    const {
      m,
      cookies: [cPa1, cPu1],
    } = await sessions(w, pa1, pu1);
    expect((await m.send('get', ME, { cookie: cPu1 })).status).toBe(200);
    expect((await m.send('get', PD(D1), { cookie: cPa1 })).status).toBe(200);
    const seeded = (await w.auditChanges('staff_account')).length;

    await w.asMigrator(async (c) => {
      await c.query("update public.staff_account set status = 'disabled' where id = $1", [
        pu1.account.id,
      ]);
      await c.query("update public.staff_account set role = 'prb_user' where id = $1", [
        pa1.account.id,
      ]);
    });

    expectError(await m.send('get', ME, { cookie: cPu1 }), 401, 'unauthorized');
    // The sessions of a disabled account end.
    expectError(await m.send('get', ME, { cookie: cPu1 }), 401, 'unauthorized');
    expectError(await m.send('get', PD(D1), { cookie: cPa1 }), 403, 'forbidden');
    const me = await m.send('get', ME, { cookie: cPa1 });
    expect(me.status).toBe(200);
    expect((me.body as { role: string }).role).toBe('prb_user');
    // The audit trigger recorded the 2 changes with the database user.
    const changes = (await w.auditChanges('staff_account')).slice(seeded);
    expect(changes).toHaveLength(2);
    for (const change of changes) expect(change.db_user).toBe('prb_migrator');
  });

  it('TC-R1-07-63 (vle_operator) a session of an account with the role vle_operator ends at the next request', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, pu1);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
    const before = await w.auditCounts();

    await w.asMigrator(async (c) => {
      await c.query("update public.staff_account set role = 'vle_operator' where id = $1", [
        pu1.account.id,
      ]);
    });
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
    expectError(await m.send('get', PH(D1), { cookie }), 401, 'unauthorized');
    expect(probeCalls.PH).toBe(0);
    // All sessions of the account ended: the old role again gives no session back.
    expect(await staffSessionKeys(w)).toEqual([]);
    await w.asMigrator(async (c) => {
      await c.query("update public.staff_account set role = 'prb_user' where id = $1", [
        pu1.account.id,
      ]);
    });
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
    // The guard writes no audit row (the 2 changes of the migrator write only audit_change).
    expect((await w.auditCounts()).event).toBe(before.event);
  });

  it('TC-R1-07-64 (guard) an account that must change its password gets 403 password_change_required on a probe', async () => {
    const w = world();
    const sa1 = await w.seed('SA1', { mustChange: true });
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, sa1);
    const before = await w.auditCounts();
    const me = await m.send('get', ME, { cookie });
    expect(me.status).toBe(200);
    expect((me.body as { passwordMustChange: boolean }).passwordMustChange).toBe(true);
    expectError(await m.send('post', PW, { cookie }), 403, 'password_change_required');
    expectError(await m.send('get', PD(D1), { cookie }), 403, 'password_change_required');
    expect(probeCalls.PW + probeCalls.PD).toBe(0);
    expect(await w.auditCounts()).toEqual(before);
  });
});

describe('GET /admin/v1/me', () => {
  it('TC-R1-07-66 GET /admin/v1/me gives the own account and the own grants only', async () => {
    const w = world();
    await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const {
      m,
      cookies: [cookie],
    } = await sessions(w, pu2);
    const res = await m.send('get', ME, { cookie });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual(
      meOf(pu2, [{ code: 'verification.work', driveCode: D1, boardCode: 'B1', venueCode: null }]),
    );
    expect(res.body).toMatchObject({
      email: 'pu2@prb.example.test',
      role: 'prb_user',
      passwordMustChange: false,
    });
    expectNoSecret(res.text, [pu2.account.passwordHash, '$argon2id$', pu2.totpSecret ?? '']);
  });
});
