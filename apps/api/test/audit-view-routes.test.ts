// The routes of the audit log view (R1-28, design §10, §16): 4 GET routes below /admin/v1/audit,
// each with exactly 1 permission marker. A request with no valid session gets 401, a staff member
// without the permission gets 403, and no grant can give audit.read or audit.export.
import { describe, expect, it } from 'vitest';
import { routeProblems, StaffRouteCheck } from '../src/staff/route-check.js';
import {
  CHAINS,
  EVENTS,
  EXPORT,
  R4,
  SEQUENCE_FLOOR,
  useAuditViewWorld,
} from './audit-view-world.js';
import { withoutUuids } from './helpers.js';
import {
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  STAFF,
  STAFF_COOKIE,
  expectError,
  tokenIn,
} from './staff-world.js';

const world = useAuditViewWorld();

// The 4 requests of TC-R1-28-04.
const REQUESTS = [`${EVENTS}?db=central`, `${EVENTS}/101`, `${EXPORT}?${R4}`, CHAINS];
// The words that no refused answer may have.
const SECRET_WORDS = ['"id"', '203.0.113.', 'ANITA ROY', 'শেখ রহমান', 'central,'];

async function auditActions(w: ReturnType<typeof world>): Promise<string[]> {
  // The seed rows (ids below SEQUENCE_FLOOR) are not new events.
  return (await w.auditEvents())
    .filter((event) => Number(event.id) >= SEQUENCE_FLOOR)
    .map((event) => String(event.action))
    .filter((action) => action.startsWith('audit.'));
}

describe('the routes of the audit log view', () => {
  it('TC-R1-28-02: each audit route has exactly 1 permission marker and the method GET', async () => {
    const w = world();
    const m = await w.app();
    const routes = m.app.get(StaffRouteCheck).routes();
    const audit = routes.filter((route) => route.path.startsWith('/admin/v1/audit'));
    expect(audit.map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      'GET /admin/v1/audit/chains',
      'GET /admin/v1/audit/events',
      'GET /admin/v1/audit/events/:id',
      'GET /admin/v1/audit/export',
    ]);
    for (const route of audit) {
      const code = route.path === EXPORT ? 'audit.export' : 'audit.read';
      expect(route.isPublic, route.path).toBe(false);
      expect(route.access, route.path).toStrictEqual([
        { kind: 'permission', code, scope: { kind: 'all' } },
      ]);
    }
    expect(routeProblems(routes)).toEqual([]);
  });

  it('TC-R1-28-04: a request with no valid session gets 401 and no data', async () => {
    const w = world();
    await w.seedAE();
    const sa1 = await w.signedIn('SA1');
    const m = sa1.m;
    const { res: step1 } = await w.step1(m, sa1.seeded);
    expect(step1.status).toBe(200);
    const pending = tokenIn(step1, PENDING_SET_COOKIE);
    if (pending === undefined) throw new Error('no pending cookie');
    const session = sa1.cookie.slice(`${STAFF_COOKIE}=`.length);
    const before = await w.auditCounts();

    const variants: { cookie?: string; headers?: Record<string, string> }[] = [
      {},
      { cookie: `${PENDING_COOKIE}=${pending}` },
      { cookie: `${STAFF_COOKIE}=${pending}` },
      { headers: { Authorization: `Bearer ${session}` } },
    ];
    for (const variant of variants) {
      for (const path of REQUESTS) {
        const res = await m.send('get', path, variant);
        expectError(res, 401, 'unauthorized');
        const text = withoutUuids(res.text);
        for (const word of SECRET_WORDS) expect(text, `${path} ${word}`).not.toContain(word);
        expect(res.headers['content-disposition']).toBeUndefined();
      }
    }
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-28-05: a staff member without the permission gets 403, and no grant can give it', async () => {
    const w = world();
    await w.seedAE();
    const pu1 = await w.signedIn('PU1');
    const pu4 = await w.signedIn('PU4');
    const sa1 = await w.signedIn('SA1');
    const m = sa1.m;
    for (const { cookie } of [pu1, pu4]) {
      for (const path of REQUESTS) {
        const res = await m.send('get', path, { cookie });
        expectError(res, 403, 'forbidden');
        for (const word of ['audit.read', 'audit.export', ...SECRET_WORDS]) {
          expect(withoutUuids(res.text), `${path} ${word}`).not.toContain(word);
        }
      }
    }
    const grants = (): Promise<number> =>
      w.central(async (c) => {
        const result = await c.query<{ n: number }>(
          'select count(*)::int as n from public.staff_permission_grant',
        );
        return result.rows[0]?.n ?? -1;
      });
    const rows = await grants();
    for (const code of ['audit.read', 'audit.export']) {
      const res = await m.send('post', `${STAFF}/${pu1.seeded.account.id}/permissions`, {
        cookie: sa1.cookie,
        body: { code, driveCode: null, reason: 'Audit access' },
      });
      expectError(res, 422, 'permission_not_allowed');
    }
    expect(await grants()).toBe(rows);
    expect(await auditActions(w)).toEqual([]);
  });

  it('TC-R1-28-07: a session before the password change gets 403 password_change_required', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('PA2');
    for (const path of REQUESTS) {
      const res = await m.send('get', path, { cookie });
      expectError(res, 403, 'password_change_required');
    }
    expect(await auditActions(w)).toEqual([]);
  });
});
