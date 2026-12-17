// The commissionerate of a police station stays in the masters (R1-12, owner answer Q7, second
// answer): no answer, no route, no audit value and no log line of the profile and of the masters
// routes has it, and it does not count for a complete address.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, expectError, records } from './account-world.js';
import {
  ADDR1,
  MASTERS,
  expectNoChange,
  useProfileWorld,
  type MastersFile,
} from './profile-world.js';

const world = useProfileWorld();

const WORD = /commissionerate/i;

// M9 of TC-R1-12-100: M0 with 17 inactive, and TP111 and TP112 with no commissionerate.
function m9(file: MastersFile): MastersFile {
  for (const row of file.commissionerates) if (row.code === '17') row.active = false;
  for (const row of file.policeStations) {
    if (row.code === 'TP111' || row.code === 'TP112') row.commissionerateCode = null;
  }
  return file;
}

describe('the commissionerate', () => {
  it('TC-R1-12-102 no answer, no route and no audit value has the commissionerate', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    await w.full(k1);
    const answers: request.Response[] = [];
    const get = async (path: string): Promise<request.Response> => {
      const res = await c.send('get', path, { cookie: k1 });
      answers.push(res);
      return res;
    };
    const address = async (permanent: Record<string, unknown>): Promise<request.Response> => {
      const res = await w.put('address', k1, {
        version: 5,
        permanent,
        confirmPermanentStateCode: permanent.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      });
      answers.push(res);
      return res;
    };

    // (a) The police stations of TD1: TP111 and TP112 name 17 in M0.
    const a = await get(`${MASTERS}/districts/TD1/police-stations`);
    expect(a.status).toBe(200);
    expect((a.body as object[]).length).toBeGreaterThan(0);
    for (const item of a.body as object[]) {
      expect(Object.keys(item)).toEqual(['code', 'nameEn', 'nameBn']);
    }

    // (b) The profile.
    const b = await w.getProfile(k1);
    answers.push(b);
    expect(b.status).toBe(200);
    const permanent = (b.body as { address: { permanent: Record<string, unknown> } }).address
      .permanent;
    expect(permanent.policeStation).toStrictEqual({
      code: 'TP111',
      nameEn: 'Asansol (North)',
      nameBn: 'আসানসোল (উত্তর)',
      active: true,
    });
    expect(b.text).not.toMatch(WORD);

    // (c), (d) No commissionerate route.
    const noRoutes = [
      `${MASTERS}/commissionerates`,
      `${MASTERS}/commissionerates/17/police-stations`,
    ];
    for (const path of noRoutes) expectError(await get(path), 404, 'not_found');

    // (e) The key commissionerateCode is not a key of the address.
    await expectNoChange(w, a1.id, async () => {
      expectError(await address({ ...ADDR1, commissionerateCode: '17' }), 400, 'bad_request');
    });

    // (f) M9: the commissionerate does not count for a complete address.
    expect(await w.loadFile(m9(w.m0()), 'R1-12 test change')).toStrictEqual({
      inserted: 0,
      updated: 3,
      unchanged: 18,
    });
    const f = await w.getProfile(k1);
    answers.push(f);
    expect(f.status).toBe(200);
    const body = f.body as {
      completeSections: string[];
      address: { permanent: { policeStation: { active: boolean } } };
    };
    expect(body.completeSections).toContain('address');
    expect(body.address.permanent.policeStation.active).toBe(true);

    // (g) A save of the address: no audit value has the commissionerate.
    const g = await address({ ...ADDR1, postOffice: 'Ushagram Bazar' });
    expect(g.status).toBe(200);
    expect((g.body as { version: number }).version).toBe(6);
    const event = (await w.auditEvents()).at(-1) ?? {};
    expect(event.action).toBe('profile.address_update');
    expect(event.request_id).toBe(g.headers['x-request-id']);
    expect(JSON.stringify(event.old_value)).not.toMatch(WORD);
    expect(JSON.stringify(event.new_value)).not.toMatch(WORD);

    for (const res of answers) expect(res.status).not.toBe(500);
    // No log line of C has a field name or a field value (without time) with the word. The
    // request log of (c) and (d) has the path that the test sent: that path is not read.
    for (const line of records(c)) {
      for (const [key, value] of Object.entries(line)) {
        if (key === 'time') continue;
        const req = value as { path?: unknown } | null;
        if (key === 'req' && typeof req?.path === 'string' && noRoutes.includes(req.path)) {
          expect(Object.keys(req)).toEqual(['method', 'path']);
          continue;
        }
        expect(key).not.toMatch(WORD);
        expect(typeof value === 'string' ? value : JSON.stringify(value)).not.toMatch(WORD);
      }
    }
  });
});
