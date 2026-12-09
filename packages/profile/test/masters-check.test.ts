// The master checks of an address and the shared lock of the masters (R1-12, planner decision
// P11), on a real PostgreSQL server with the masters of M0.
import { withAdmin } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  checkAddressMasters,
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

const ADDR1: AddressValues = {
  line: '12/3 Station Road, Ushagram',
  districtCode: 'TD1',
  subdivisionCode: 'TS11',
  policeStationCode: 'TP111',
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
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
  it('TC-R1-12-44 an unknown code and a code of another parent', async () => {
    expect(await check('permanent', {})).toEqual([]);
    expect(await check('permanent', { policeStationCode: 'TP121' })).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_mismatch' },
    ]);
    expect(
      await check('permanent', { subdivisionCode: 'TS21', policeStationCode: 'TP211' }),
    ).toEqual([{ path: 'permanent.subdivisionCode', code: 'master_mismatch' }]);
    expect(await check('communication', { policeStationCode: 'TP999' })).toEqual([
      { path: 'communication.policeStationCode', code: 'master_unknown' },
    ]);
    expect(
      await check('permanent', {
        districtCode: 'TD8',
        subdivisionCode: 'TS88',
        policeStationCode: 'TP888',
      }),
    ).toEqual([
      { path: 'permanent.districtCode', code: 'master_unknown' },
      { path: 'permanent.subdivisionCode', code: 'master_unknown' },
      { path: 'permanent.policeStationCode', code: 'master_unknown' },
    ]);
  });

  it('TC-R1-12-45 a row or a parent that is not active', async () => {
    expect(await check('permanent', { policeStationCode: 'TP119' })).toEqual([
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
    expect(
      await check('permanent', { subdivisionCode: 'TS19', policeStationCode: 'TP191' }),
    ).toEqual([
      { path: 'permanent.subdivisionCode', code: 'master_inactive' },
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
    expect(
      await check('permanent', {
        districtCode: 'TD9',
        subdivisionCode: 'TS91',
        policeStationCode: 'TP911',
      }),
    ).toEqual([
      { path: 'permanent.districtCode', code: 'master_inactive' },
      { path: 'permanent.subdivisionCode', code: 'master_inactive' },
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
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
