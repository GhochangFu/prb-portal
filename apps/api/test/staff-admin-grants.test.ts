// The grants of the staff accounts in the admin group M (R1-07, permission staff.manage): a super
// admin grants a permission with a scope and revokes it. The catalogue refuses a bad code, scope,
// role or drive; 2 equal grants give 1 active grant; a revoke keeps the row; a change applies to
// an open session at its next request.
import { describe, expect, it } from 'vitest';
import { PH } from './staff-probes.js';
import {
  D1,
  D2,
  IPA,
  IPB,
  ME,
  STAFF,
  expectActor,
  expectError,
  grantRows,
  useStaffWorld,
  type ApiApp,
  type Row,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

// Logs in each account, each from its own IP address (the IP limit of the login).
async function logins(w: StaffWorld, m: ApiApp, ...seeded: Seeded[]): Promise<string[]> {
  const cookies: string[] = [];
  let n = 10;
  for (const one of seeded) {
    n += 1;
    cookies.push(await w.login(m, one, { ip: `203.0.113.${String(n)}` }));
  }
  return cookies;
}

async function grantCount(w: StaffWorld): Promise<number> {
  return w.central(async (c) => {
    const result = await c.query<{ n: number }>(
      'select count(*)::int as n from public.staff_permission_grant',
    );
    return result.rows[0]?.n ?? 0;
  });
}

function activeOf(rows: Row[]): Row[] {
  return rows.filter((row) => row.revoked_at === null);
}

describe('grant a permission', () => {
  it('TC-R1-07-76 a grant with a scope writes 1 audit event, and the user sees it in me', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const before = await w.auditCounts();
    const path = `${STAFF}/${pu3.account.id}/permissions`;

    const a = await m.send('post', path, {
      cookie,
      body: { code: 'helpdesk.search', driveCode: D1, reason: 'Helpdesk duty' },
    });
    expect(a.status).toBe(201);
    // A later granted_at: GET /admin/v1/me gives the grants in the order of granted_at.
    w.at(1);
    const b = await m.send('post', path, {
      cookie,
      body: { code: 'verification.work', driveCode: D1, venueCode: 'V07', reason: 'Venue check' },
    });
    expect(b.status).toBe(201);
    for (const res of [a, b]) {
      expect(Object.keys(res.body as object)).toEqual(['grantId']);
    }
    const idA = (a.body as { grantId: string }).grantId;
    const idB = (b.body as { grantId: string }).grantId;

    expect(await w.auditCounts()).toEqual({ event: before.event + 2, change: before.change + 2 });
    const events = await w.auditEvents('staff.permission_grant');
    expect(events).toHaveLength(2);
    expectActor(events[0] ?? {}, sa1.account, IPA, a);
    expectActor(events[1] ?? {}, sa1.account, IPA, b);
    expect(events[0]).toMatchObject({
      object_type: 'staff_account',
      object_id: pu3.account.id,
      reason: 'Helpdesk duty',
    });
    expect(events[0]?.new_value).toStrictEqual({
      grantId: idA,
      code: 'helpdesk.search',
      driveCode: D1,
      boardCode: null,
      venueCode: null,
    });
    expect(events[1]?.new_value).toStrictEqual({
      grantId: idB,
      code: 'verification.work',
      driveCode: D1,
      boardCode: null,
      venueCode: 'V07',
    });
    const changes = await w.auditChanges('staff_permission_grant');
    expect(changes.map((change) => change.operation)).toEqual(['INSERT', 'INSERT']);

    const { cookie: own } = await w.enrol(m, pu3, { ip: IPB });
    const me = await m.send('get', ME, { cookie: own, ip: IPB });
    expect(me.status).toBe(200);
    expect((me.body as { permissions: unknown[] }).permissions).toEqual([
      { code: 'helpdesk.search', driveCode: D1, boardCode: null, venueCode: null },
      { code: 'verification.work', driveCode: D1, boardCode: null, venueCode: 'V07' },
    ]);
  });

  it('TC-R1-07-77 the catalogue refuses a bad code, scope, role or drive', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const pu3 = await w.seed('PU3');
    await w.seed('VO1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();
    const rows = await grantCount(w);
    const grant = (seeded: Seeded, body: Record<string, unknown>) =>
      m.send('post', `${STAFF}/${seeded.account.id}/permissions`, {
        cookie,
        body: { ...body, reason: 'x' },
      });

    const cases: [Seeded, Record<string, unknown>, string][] = [
      [pu3, { code: 'no.such.code', driveCode: D1 }, 'unknown_permission'], // (a)
      [pu3, { code: 'helpdesk.search' }, 'scope_not_allowed'], // (b)
      [pu3, { code: 'helpdesk.search', driveCode: 'zz99' }, 'unknown_drive'], // (c)
      [pu3, { code: 'staff.manage' }, 'permission_not_allowed'], // (d)
      [pu3, { code: 'payment.reconcile', driveCode: D1, boardCode: 'B1' }, 'scope_not_allowed'], // (e)
      [
        pu3,
        { code: 'verification.work', driveCode: D1, boardCode: 'B1', venueCode: 'V07' },
        'scope_not_allowed',
      ], // (f)
      [pu3, { code: 'esahaj.kiosk', driveCode: D1 }, 'permission_not_allowed'], // (g)
      [pa1, { code: 'helpdesk.search', driveCode: D1 }, 'role_takes_no_grants'], // (h)
    ];
    for (const [seeded, body, error] of cases) {
      expectError(await grant(seeded, body), 422, error);
    }
    expect(await grantCount(w)).toBe(rows);
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-07-77 (dashboard) a grant of dashboard.read to a prb_user gives 422 permission_not_allowed', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();
    const rows = await grantCount(w);
    const res = await m.send('post', `${STAFF}/${pu3.account.id}/permissions`, {
      cookie,
      body: { code: 'dashboard.read', driveCode: D1, reason: 'Dashboard' },
    });
    expectError(res, 422, 'permission_not_allowed');
    expect(await grantCount(w)).toBe(rows);
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-07-78 2 equal grants at the same time: exactly 1 active grant', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const [c1, c2] = await logins(w, m, sa1, sa2);
    const path = `${STAFF}/${pu3.account.id}/permissions`;
    const body = { code: 'helpdesk.search', driveCode: D2, reason: 'Helpdesk duty' };
    const results = await Promise.all([
      m.send('post', path, { cookie: c1 ?? '', body }),
      m.send('post', path, { cookie: c2 ?? '', body }),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    const refused = results.find((res) => res.status === 409);
    if (refused === undefined) throw new Error('no 409');
    expectError(refused, 409, 'grant_exists');
    expectError(await m.send('post', path, { cookie: c1 ?? '', body }), 409, 'grant_exists');
    expect(activeOf(await grantRows(w, pu3.account.id))).toHaveLength(1);
    expect(await w.auditEvents('staff.permission_grant')).toHaveLength(1);
  });
});

describe('revoke a permission', () => {
  it('TC-R1-07-79 a revoke sets revoked_at, and a grant of another account gives 404', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const [g1] = await grantRows(w, pu1.account.id);
    const [g2] = await grantRows(w, pu2.account.id);
    if (g1 === undefined || g2 === undefined) throw new Error('no grant');
    const before = await w.auditCounts();
    const path = `${STAFF}/${pu1.account.id}/permissions/${String(g1.id)}`;

    const res = await m.send('delete', path, { cookie, body: { reason: 'Duty ended' } });
    expect(res.status).toBe(204);
    const rows = await grantRows(w, pu1.account.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.revoked_at).not.toBeNull();
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('staff.permission_revoke');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(events[0]).toMatchObject({
      object_type: 'staff_account',
      object_id: pu1.account.id,
      reason: 'Duty ended',
    });
    expect(events[0]?.old_value).toStrictEqual({
      grantId: g1.id,
      code: 'helpdesk.search',
      driveCode: D1,
      boardCode: null,
      venueCode: null,
    });
    const changes = await w.auditChanges('staff_permission_grant');
    expect(changes.at(-1)).toMatchObject({ operation: 'UPDATE' });

    expectError(
      await m.send('delete', path, { cookie, body: { reason: 'Duty ended' } }),
      404,
      'grant_not_found',
    );
    expectError(
      await m.send('delete', `${STAFF}/${pu1.account.id}/permissions/${String(g2.id)}`, {
        cookie,
        body: { reason: 'Duty ended' },
      }),
      404,
      'grant_not_found',
    );
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    expect(activeOf(await grantRows(w, pu2.account.id))).toHaveLength(1);
  });

  it('TC-R1-07-62 a revoke and a new grant apply to the open session at the next request', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const own = await w.login(m, pu1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    const [g1] = await grantRows(w, pu1.account.id);
    if (g1 === undefined) throw new Error('no grant');

    expect((await m.send('get', PH(D1), { cookie: own, ip: IPB })).status).toBe(200);
    const revoke = await m.send(
      'delete',
      `${STAFF}/${pu1.account.id}/permissions/${String(g1.id)}`,
      { cookie, body: { reason: 'Duty ended' } },
    );
    expect(revoke.status).toBe(204);
    expectError(await m.send('get', PH(D1), { cookie: own, ip: IPB }), 403, 'forbidden');
    const grant = await m.send('post', `${STAFF}/${pu1.account.id}/permissions`, {
      cookie,
      body: { code: 'helpdesk.search', driveCode: D1, reason: 'Back on duty' },
    });
    expect(grant.status).toBe(201);
    expect((await m.send('get', PH(D1), { cookie: own, ip: IPB })).status).toBe(200);
  });
});
