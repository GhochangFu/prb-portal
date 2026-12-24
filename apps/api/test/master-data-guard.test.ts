// R1-107 (design §10, §16; lead decision L1): who can change the master data, and the guard of the
// requests.
import { describe, expect, it } from 'vitest';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import {
  MASTER_DATA,
  NAMES,
  REASON,
  goodCalls,
  masterTables,
  mget,
  mpost,
  noWrite,
  reader,
  readerOf,
  refused,
  sa2,
  storeSession,
  useMasterWorld,
} from './master-data-world.js';
import { SESSION, STAFF, STAFF_COOKIE } from './staff-world.js';

const world = useMasterWorld();

const GETS = ['export', 'districts', 'districts/TD2'];

describe('the access to the change routes of the master data', () => {
  it('TC-R1-107-02 only a super admin changes the master data', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const pa1 = await reader(w, 'PA1');
    const pu1 = await reader(w, 'PU1');
    const vo1 = await w.seedStaff('VO1');
    const vo1Cookie = await storeSession(vo1.m, vo1.seeded.account.id);
    const calls = await goodCalls(sa1);
    await noWrite(w, async () => {
      for (const { path, body } of calls) {
        for (const { m, cookie } of [pa1, pu1]) {
          refused(await mpost(m, path, body, { cookie }), 403, 'forbidden');
        }
        // The guard ends each session of a VLE operator in the admin group: 401 before the
        // permission check.
        refused(await mpost(vo1.m, path, body, { cookie: vo1Cookie }), 401, 'unauthorized');
      }
    });
    for (const { path, body, status } of calls) {
      const res = await sa1.post(path, body);
      expect(res.status, `${path} ${res.text}`).toBe(status);
      expect(Object.keys(res.body as object)).toEqual(['row']);
    }
  });

  it('TC-R1-107-02 (marker) each change route has 1 permission marker', async () => {
    const { m } = await world().seedStaff('SA1');
    const routes = m.app
      .get(StaffRouteCheck, { strict: false })
      .routes()
      .filter((route) => route.method !== 'GET' && route.path.includes('/master-data'));
    expect(routes.map((route) => `${route.method} ${route.path}`).sort()).toStrictEqual([
      'POST /admin/v1/master-data/:list',
      'POST /admin/v1/master-data/:list/:code/active',
      'POST /admin/v1/master-data/:list/:code/names',
      'POST /admin/v1/master-data/police-stations/:code/unit',
    ]);
    for (const route of routes) {
      expect(route.isPublic).toBe(false);
      expect(route.access, route.path).toStrictEqual([
        { kind: 'permission', code: 'master.manage', scope: { kind: 'all' } },
      ]);
    }
  });

  it('TC-R1-107-03 each route needs a staff session, and the candidate group has no route', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const { m } = sa1;
    const calls = await goodCalls(sa1);
    const c = await w.capp();
    const candidate = (await w.account('A1', { draft: false })).cookie;
    const ended = (await sa2(w)).cookie;
    const logout = await m.send('delete', SESSION, { cookie: ended });
    expect(logout.status, logout.text).toBe(204);

    await noWrite(w, async () => {
      for (const options of [
        {},
        { cookie: `${STAFF_COOKIE}=${'A'.repeat(43)}` },
        { cookie: ended },
        { cookie: candidate },
      ]) {
        for (const path of GETS) refused(await mget(m, path, options), 401, 'unauthorized');
        for (const { path, body } of calls) {
          refused(await mpost(m, path, body, options), 401, 'unauthorized');
        }
      }
      for (const path of GETS) {
        const res = await c.send('get', `${MASTER_DATA}/${path}`, { cookie: candidate });
        refused(res, 404, 'not_found');
      }
      for (const { path, body } of calls) {
        const res = await c.send('post', `${MASTER_DATA}/${path}`, {
          cookie: candidate,
          body: { reason: REASON, ...body },
        });
        refused(res, 404, 'not_found');
      }
    });
  });

  it('TC-R1-107-04 a request from another origin or with another content type is refused', async () => {
    const w = world();
    const { m, cookie } = await reader(w, 'SA1');
    const body = { code: 'TD3', ...NAMES };
    await noWrite(w, async () => {
      for (const origin of [null, 'https://evil.example']) {
        const res = await mpost(m, 'districts', body, { cookie, origin });
        expect(res.status, res.text).toBe(403);
      }
      const form = new URLSearchParams({ ...body, reason: REASON }).toString();
      const res = await m.send('post', `${MASTER_DATA}/districts`, {
        cookie,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      refused(res, 415, 'unsupported_media_type');
    });
    expect((await masterTables(w)).map((row) => row.code)).not.toContain('TD3');
    // The same body from the console is good.
    expect((await mpost(m, 'districts', body, { cookie })).status).toBe(201);
  });

  it('TC-R1-107-06 the role is read for each request', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const second = readerOf(await sa2(w));
    const version = await second.version('districts/TD1');
    const role = await sa1.m.send('put', `${STAFF}/${second.seeded.account.id}/role`, {
      cookie: sa1.cookie,
      body: { role: 'prb_admin', reason: 'New duty' },
    });
    expect(role.status, role.text).toBe(200);
    const body = { nameEn: 'Bardhaman West', nameBn: 'পশ্চিম বর্ধমান', version };
    await noWrite(w, async () => {
      refused(await second.post('districts/TD1/names', body), 403, 'forbidden');
    });
    // The same session still reads, and the same body is good for a super admin.
    expect((await second.get('districts/TD1')).status).toBe(200);
    expect((await sa1.post('districts/TD1/names', body)).status).toBe(200);
  });

  it('TC-R1-107-14 a list or a code that is not there gives master_not_found', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const version = await sa1.version('districts/TD1');
    await noWrite(w, async () => {
      const answers = [];
      for (const list of ['candidate_profile', 'police_station', 'States']) {
        answers.push(
          await sa1.get(list),
          await sa1.get(`${list}/TD1`),
          await sa1.post(list, { code: 'TD3', ...NAMES }),
          await sa1.post(`${list}/TD1/names`, { ...NAMES, version }),
          await sa1.post(`${list}/TD1/active`, { active: false, version }),
        );
      }
      for (const code of ['ZZ9', 'td1', 'TD1%00']) {
        answers.push(
          await sa1.get(`districts/${code}`),
          await sa1.post(`districts/${code}/names`, { ...NAMES, version }),
          await sa1.post(`districts/${code}/active`, { active: false, version }),
          await sa1.post(`police-stations/${code}/unit`, { commissionerate: '17', version }),
        );
      }
      for (const res of answers) {
        refused(res, 404, 'master_not_found');
        expect(res.text).not.toMatch(/candidate_profile|police_station|select|relation/i);
      }
    });
  });
});
