// R1-107 (design §10, §16; lead decision L1): who can read the master data in the admin group.
import { describe, expect, it } from 'vitest';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import {
  masterEvents,
  mget,
  reader,
  refused,
  useMasterWorld,
  type StaffApiApp,
} from './master-data-world.js';
import { STAFF_COOKIE } from './staff-world.js';

const world = useMasterWorld();

const PATHS = ['export', 'districts', 'districts/TD2'];

// A staff session in the session store, with no login (VO1: its role has no login in M).
async function storeSession(m: StaffApiApp, accountId: string): Promise<string> {
  const { sessions } = m.runtime();
  const made = await sessions.create(accountId, await sessions.generation(accountId));
  if (made === undefined) throw new Error('no session');
  return `${STAFF_COOKIE}=${made.token}`;
}

describe('the access to the read routes of the master data', () => {
  it('TC-R1-107-01 a super admin and a PRB admin read; each other role gets no row', async () => {
    const w = world();
    const pu1 = await reader(w, 'PU1');
    const vo1 = await w.seedStaff('VO1');
    const vo1Cookie = await storeSession(vo1.m, vo1.seeded.account.id);
    for (const path of PATHS) {
      // The guard ends each session of a VLE operator in the admin group: 401 before the
      // permission check.
      for (const [res, status, error] of [
        [await pu1.get(path), 403, 'forbidden'],
        [await mget(vo1.m, path, { cookie: vo1Cookie }), 401, 'unauthorized'],
      ] as const) {
        refused(res, status, error);
        for (const word of ['Nadia', 'TD2', 'master.read']) expect(res.text).not.toContain(word);
      }
    }
    expect(await masterEvents(w)).toEqual([]);

    for (const name of ['SA1', 'PA1'] as const) {
      const staff = await reader(w, name);
      for (const path of PATHS) {
        const res = await staff.get(path);
        expect(res.status, `${name} ${path}`).toBe(200);
        expect(res.text).toContain('Nadia');
      }
    }
    expect(await masterEvents(w)).toHaveLength(6);
  });

  it('TC-R1-107-01 (marker) each read route has 1 permission marker', async () => {
    const { m } = await world().seedStaff('PA1');
    const routes = m.app
      .get(StaffRouteCheck, { strict: false })
      .routes()
      .filter((route) => route.method === 'GET' && route.path.includes('/master-data'));
    expect(routes.map((route) => route.path).sort()).toStrictEqual([
      '/admin/v1/master-data/:list',
      '/admin/v1/master-data/:list/:code',
      '/admin/v1/master-data/export',
    ]);
    for (const route of routes) {
      expect(route.isPublic).toBe(false);
      expect(route.access, route.path).toStrictEqual([
        { kind: 'permission', code: 'master.read', scope: { kind: 'all' } },
      ]);
    }
  });
});
