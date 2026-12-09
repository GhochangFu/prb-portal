// The master checks of an address and the shared lock of the masters (R1-12, planner decision
// P11), on a real PostgreSQL server with the masters of M0.
import { withAdmin } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  checkAddressMasters,
  listPoliceStationsOfDistrict,
  listStates,
  loadMasters,
  lockMastersShared,
  MASTERS_LOCK,
  type AddressValues,
} from '../src/index.js';
import { CENTRAL, startMastersWorld, type MastersWorld } from './masters-world.js';

let w: MastersWorld;

beforeAll(async () => {
  w = await startMastersWorld();
  await w.seed();
});

afterAll(async () => {
  await w.stop();
});

// The addresses of the test-case notes (Part 2b): ADDR1 and ADDR2 in West Bengal, ADDR3 in Assam.
const ADDR1: AddressValues = {
  stateCode: 'IN-WB',
  line: '12/3 Station Road, Ushagram',
  districtCode: 'TD1',
  districtName: null,
  policeStationCode: 'TP111',
  policeStationName: null,
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
};
const ADDR2: AddressValues = {
  stateCode: 'IN-WB',
  line: '১২ স্টেশন রোড, কৃষ্ণনগর',
  districtCode: 'TD2',
  districtName: null,
  policeStationCode: 'TP211',
  policeStationName: null,
  postOffice: 'Krishnanagar',
  pinCode: '741101',
  railwayStation: 'Krishnanagar City Junction',
};
const ADDR3: AddressValues = {
  stateCode: 'IN-AS',
  line: '45 Lake View Road',
  districtCode: null,
  districtName: 'Sample District',
  policeStationCode: null,
  policeStationName: 'Sample Town',
  postOffice: 'Sample Town',
  pinCode: '560001',
  railwayStation: 'Sample Town Halt',
};

function check(prefix: 'permanent' | 'communication', changes: Partial<AddressValues>) {
  return checkAddressMasters(w.appDb, prefix, { ...ADDR1, ...changes });
}

// True when a session waits for the exclusive advisory lock of the masters (7266, 1).
async function loaderWaits(): Promise<boolean> {
  return withAdmin(w.world, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      "select count(*)::int as n from pg_locks where locktype = 'advisory' and classid = 7266 and objid = 1 and objsubid = 2 and not granted",
    );
    return (result.rows[0]?.n ?? 0) > 0;
  });
}

describe('the master checks of an address', () => {
  it('TC-R1-12-44 an unknown code and a police station of another district', async () => {
    expect(await check('permanent', {})).toEqual([]);
    // (a) A police station of another district.
    expect(await check('permanent', { policeStationCode: 'TP211' })).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_mismatch' },
    ]);
    // (c) An unknown police station.
    expect(await check('permanent', { policeStationCode: 'TP999' })).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_unknown' },
    ]);
    // (d) The district TD2 with the police station TP111 of TD1.
    expect(await check('permanent', { districtCode: 'TD2' })).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_mismatch' },
    ]);
    // (f) An unknown district: TP111 is not a police station of it.
    expect(await check('permanent', { districtCode: 'TD8' })).toEqual([
      { path: 'permanent.districtCode', code: 'master_unknown' },
      { path: 'permanent.policeStationCode', code: 'master_mismatch' },
    ]);
    // (e) The address for communication: ADDR2 with TP111.
    expect(
      await checkAddressMasters(w.appDb, 'communication', { ...ADDR2, policeStationCode: 'TP111' }),
    ).toEqual([{ path: 'communication.policeStationCode', code: 'master_mismatch' }]);
    expect(await checkAddressMasters(w.appDb, 'communication', ADDR2)).toEqual([]);
  });

  it('TC-R1-12-45 a row or a parent that is not active', async () => {
    // (a) An inactive police station.
    expect(await check('permanent', { policeStationCode: 'TP119' })).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
    // (b) TP191 is active, but its subdivision TS19 is inactive.
    expect(await check('permanent', { policeStationCode: 'TP191' })).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
    // (c) An inactive district and its police station.
    expect(await check('permanent', { districtCode: 'TD9', policeStationCode: 'TP911' })).toEqual([
      { path: 'permanent.districtCode', code: 'master_inactive' },
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
  });

  it('TC-R1-12-84 (masters) the state of an address', async () => {
    expect(await checkAddressMasters(w.appDb, 'permanent', ADDR3)).toEqual([]);
    expect(
      await checkAddressMasters(w.appDb, 'permanent', { ...ADDR3, stateCode: 'IN-LD' }),
    ).toEqual([{ path: 'permanent.stateCode', code: 'master_inactive' }]);
    expect(
      await checkAddressMasters(w.appDb, 'permanent', { ...ADDR3, stateCode: 'IN-ZZ' }),
    ).toEqual([{ path: 'permanent.stateCode', code: 'master_unknown' }]);
  });

  it('TC-R1-12-83 (masters) the active states sorted by the English name', async () => {
    expect(await listStates(w.appDb)).toStrictEqual([
      { code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম' },
      { code: 'IN-DL', nameEn: 'Delhi', nameBn: 'দিল্লি' },
      { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ' },
    ]);
  });

  it('TC-R1-12-21 (masters) the police stations of a district', async () => {
    // TP119 is inactive; TP191 is active, but its subdivision TS19 is inactive.
    expect(await listPoliceStationsOfDistrict(w.appDb, 'TD1')).toStrictEqual([
      { code: 'TP111', nameEn: 'Asansol (North)', nameBn: 'আসানসোল (উত্তর)' },
      { code: 'TP112', nameEn: 'Asansol (South)', nameBn: 'আসানসোল (দক্ষিণ)' },
      { code: 'TP121', nameEn: 'Durgapur', nameBn: 'দুর্গাপুর' },
    ]);
    const td2 = await listPoliceStationsOfDistrict(w.appDb, 'TD2');
    expect(td2?.map((item) => item.code)).toStrictEqual(['TP211']);
    // TD9 is inactive; TD3 is not there.
    expect(await listPoliceStationsOfDistrict(w.appDb, 'TD9')).toBeUndefined();
    expect(await listPoliceStationsOfDistrict(w.appDb, 'TD3')).toBeUndefined();
  });

  it('TC-R1-12-49 (lock key) the masters use the advisory lock (7266, 1)', () => {
    // (7266, 1) is the lock of another item (R1-07). The tests of the lock read pg_locks with
    // classid 7266 and objid 1.
    expect(MASTERS_LOCK).toEqual([7266, 1]);
  });

  it('TC-R1-12-49 the shared lock of an address save makes a load wait until the commit', async () => {
    const file = w.m0();
    for (const row of file.policeStations) if (row.code === 'TP111') row.active = false;
    let load: Promise<unknown> | undefined;
    await w.appDb.transaction().execute(async (trx) => {
      await lockMastersShared(trx);
      load = loadMasters(w.migratorDb, { fileText: JSON.stringify(file), reason: 'R1-12 test' });
      load.catch(() => undefined);
      const end = Date.now() + 10_000;
      while (!(await loaderWaits())) {
        if (Date.now() > end) throw new Error('the loader does not wait for the lock');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      // The load waits: the check in the transaction still sees TP111 active.
      expect(await checkAddressMasters(trx, 'permanent', ADDR1)).toEqual([]);
    });
    expect(await load).toEqual({ inserted: 0, updated: 1, unchanged: 20 });
    expect(await check('permanent', {})).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
  });
});
