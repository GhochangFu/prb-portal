// R1-107 (lead decision L4): the commissionerate of a police station in the console. A candidate
// never sees it (R1-12).
import { describe, expect, it } from 'vitest';
import {
  masterTables,
  noWrite,
  reader,
  refused,
  useMasterWorld,
  type HoldWorld,
} from './master-data-world.js';
import { ADDR1, MASTERS } from './profile-world.js';

const world = useMasterWorld();

async function stationOf(w: HoldWorld, code: string): Promise<Record<string, unknown>> {
  const row = (await masterTables(w)).find(
    (item) => item.list === 'police_station' && item.code === code,
  );
  const stored = JSON.parse(String(row?.row)) as Record<string, unknown>;
  Reflect.deleteProperty(stored, 'updated_at');
  return stored;
}

describe('the commissionerate of a police station', () => {
  it('TC-R1-107-36 it is set and cleared, and the other columns stay', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const before = await stationOf(w, 'TP121');
    const set = await sa1.change('police-stations/TP121/unit', { commissionerate: '17' });
    expect(set.commissionerate).toEqual({ code: '17', nameEn: 'Test Commissionerate Seventeen' });
    expect(await stationOf(w, 'TP121')).toEqual({ ...before, commissionerate_code: '17' });
    const cleared = await sa1.change('police-stations/TP121/unit', { commissionerate: null });
    expect(cleared.commissionerate).toBeNull();
    expect(await stationOf(w, 'TP121')).toEqual({ ...before, commissionerate_code: null });
  });

  it('TC-R1-107-37 a commissionerate that is inactive, unknown or the same', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const tp121 = await sa1.version('police-stations/TP121');
    const tp119 = await sa1.version('police-stations/TP119');
    const ts11 = await sa1.version('subdivisions/TS11');
    const unit = (path: string, version: string, body: Record<string, unknown>) =>
      sa1.post(`${path}/unit`, { version, ...body });
    await noWrite(w, async () => {
      for (const [path, version, commissionerate, status, error] of [
        ['police-stations/TP121', tp121, '19', 422, 'master_commissionerate_inactive'],
        ['police-stations/TP121', tp121, '99', 422, 'master_commissionerate_unknown'],
        ['police-stations/TP121', tp121, '17\u0000', 422, 'master_commissionerate_unknown'],
        ['police-stations/TP121', tp121, null, 409, 'no_change'],
        ['police-stations/TP119', tp119, '19', 422, 'master_commissionerate_inactive'],
        // This path has no route.
        ['subdivisions/TS11', ts11, '17', 404, 'not_found'],
      ] as const) {
        refused(await unit(path, version, { commissionerate }), status, error);
      }
      // The key is necessary: null clears the commissionerate.
      for (const body of [{}, { commissionerate: 17 }]) {
        refused(await unit('police-stations/TP121', tp121, body), 400, 'bad_request');
      }
    });
  });

  it('TC-R1-107-38 a candidate never sees the commissionerate', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    await sa1.change('police-stations/TP121/unit', { commissionerate: '17' });
    const { cookie } = await w.account('A1', { draft: false });
    const c = await w.capp();
    const profile = await w.getProfile(cookie);
    const saved = await w.put('address', cookie, {
      version: (profile.body as { version: number }).version,
      permanent: { ...ADDR1, policeStationCode: 'TP121' },
      confirmPermanentStateCode: 'IN-WB',
      communicationSameAsPermanent: true,
      communication: null,
    });
    expect(saved.status, saved.text).toBe(200);
    const view = await w.getProfile(cookie);
    expect(view.text).toContain('TP121');
    const stations = await c.send('get', `${MASTERS}/districts/TD1/police-stations`, { cookie });
    expect(stations.text).toContain('TP121');
    const answers = [
      saved,
      view,
      stations,
      await c.send('get', `${MASTERS}/states`, { cookie }),
      await c.send('get', `${MASTERS}/districts`, { cookie }),
    ];
    for (const res of answers) {
      expect(res.status, res.text).toBe(200);
      expect(res.text).not.toMatch(/commissionerate/i);
      expect(res.text).not.toContain('কমিশনারেট');
    }
  });
});
