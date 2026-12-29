// The lists and the detail of the master data for the console (R1-107), as prb_admin on a real
// PostgreSQL server with the rows of M0.
import type { Transaction } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MASTER_LISTS,
  MASTER_VERSION_PATTERN,
  addMasterRow,
  isMasterList,
  listMasterRows,
  parentListOf,
  readMasterDetail,
  tableOfList,
  writeSection,
  type AddressValues,
  type MasterDetail,
  type MasterList,
  type MasterListQuery,
} from '../src/index.js';
import { CENTRAL, startMastersWorld, withP127, type MastersWorld } from './masters-world.js';

let w: MastersWorld;

beforeAll(async () => {
  w = await startMastersWorld();
  await w.seed();
});

afterAll(async () => {
  await w.stop();
});

const ALL: MasterListQuery = { q: null, parent: null, active: null, after: null, limit: 50 };

function list(name: MasterList, query: Partial<MasterListQuery> = {}) {
  return listMasterRows(w.adminDb, name, { ...ALL, ...query });
}

async function codes(name: MasterList, query: Partial<MasterListQuery> = {}): Promise<string[]> {
  const page = await list(name, query);
  // These queries fit on 1 page: the total is the number of the rows.
  expect(page.total).toBe(page.items.length);
  expect(page.more).toBe(false);
  return page.items.map((row) => row.code);
}

function inSnapshot<T>(fn: (trx: Transaction<unknown>) => Promise<T>): Promise<T> {
  return w.adminDb.transaction().setIsolationLevel('repeatable read').execute(fn);
}

function detail(name: MasterList, code: string): Promise<MasterDetail | undefined> {
  return inSnapshot((trx) => readMasterDetail(trx, name, code));
}

const TD1 = { code: 'TD1', nameEn: 'Paschim Bardhaman' };
const TS11 = { code: 'TS11', nameEn: 'Asansol Sadar' };

describe('the lists of the master data', () => {
  it('TC-R1-107-07 (store) each list has its rows with the parents, in byte order', async () => {
    expect(await codes('states')).toEqual(['IN-AS', 'IN-DL', 'IN-LD', 'IN-WB']);
    expect(await codes('commissionerates')).toEqual(['17', '19']);
    expect(await codes('districts')).toEqual(['TD1', 'TD2', 'TD9']);
    expect(await codes('subdivisions')).toEqual(['TS11', 'TS12', 'TS19', 'TS21', 'TS91']);
    expect(await codes('police-stations')).toEqual([
      'TP111',
      'TP112',
      'TP119',
      'TP121',
      'TP191',
      'TP211',
      'TP911',
    ]);

    const none = { parent: null, district: null, commissionerate: null };
    const version = expect.stringMatching(MASTER_VERSION_PATTERN) as string;
    const first = async (name: MasterList, index = 0) => (await list(name)).items[index];
    expect(await first('states', 2)).toStrictEqual({
      list: 'states',
      code: 'IN-LD',
      nameEn: 'Lakshadweep',
      nameBn: 'লাক্ষাদ্বীপ'.normalize('NFC'),
      active: false,
      version,
      ...none,
    });
    expect(await first('commissionerates')).toStrictEqual({
      list: 'commissionerates',
      code: '17',
      nameEn: 'Test Commissionerate Seventeen',
      nameBn: 'পরীক্ষা কমিশনারেট সতেরো'.normalize('NFC'),
      active: true,
      version,
      ...none,
    });
    expect(await first('districts')).toStrictEqual({
      list: 'districts',
      ...TD1,
      nameBn: 'পশ্চিম বর্ধমান'.normalize('NFC'),
      active: true,
      version,
      ...none,
    });
    expect(await first('subdivisions')).toStrictEqual({
      list: 'subdivisions',
      ...TS11,
      nameBn: 'আসানসোল সদর'.normalize('NFC'),
      active: true,
      version,
      ...none,
      parent: TD1,
    });
    expect(await first('police-stations')).toStrictEqual({
      list: 'police-stations',
      code: 'TP111',
      nameEn: 'Asansol (North)',
      nameBn: 'আসানসোল (উত্তর)'.normalize('NFC'),
      active: true,
      version,
      parent: TS11,
      district: TD1,
      commissionerate: { code: '17', nameEn: 'Test Commissionerate Seventeen' },
    });
    expect(await first('police-stations', 3)).toMatchObject({
      code: 'TP121',
      parent: { code: 'TS12', nameEn: 'Durgapur' },
      district: TD1,
      commissionerate: null,
    });
  });

  it('TC-R1-107-07 (names) the names of the lists', () => {
    expect(MASTER_LISTS.map(tableOfList)).toEqual([
      'state',
      'commissionerate',
      'district',
      'subdivision',
      'police_station',
    ]);
    expect(MASTER_LISTS.map(parentListOf)).toEqual([null, null, null, 'districts', 'subdivisions']);
    expect(MASTER_LISTS.every(isMasterList)).toBe(true);
    for (const value of ['', 'state', 'police_station', 'candidate_profile', 'toString']) {
      expect(isMasterList(value), value).toBe(false);
    }
  });

  it('TC-R1-107-08 (store) the search finds a part of the code or of a name', async () => {
    const kotwali = 'কোতোয়ালি';
    expect(kotwali.normalize('NFD')).not.toBe(kotwali.normalize('NFC'));
    const cases: [string, string[]][] = [
      ['asansol', ['TP111', 'TP112']],
      ['ASANSOL (n', ['TP111']],
      ['tp12', ['TP121']],
      [kotwali.normalize('NFC'), ['TP211']],
      [kotwali.normalize('NFD'), ['TP211']],
      ['zzz', []],
    ];
    for (const [q, expected] of cases) {
      expect(await codes('police-stations', { q }), q).toEqual(expected);
    }
    expect(await codes('states', { q: 'in-w' })).toEqual(['IN-WB']);
    expect(await codes('commissionerates', { q: 'closed' })).toEqual(['19']);
    expect(await codes('districts', { q: 'nad' })).toEqual(['TD2']);
    expect(await codes('subdivisions', { q: 'sadar' })).toEqual(['TS11', 'TS21']);
  });

  it('TC-R1-107-09 (store) a wildcard or SQL in the search is normal text', async () => {
    const before = await w.state();
    for (const q of ['%', '_', '\\', "' or 1=1 --", 'zz;drop']) {
      for (const name of MASTER_LISTS) expect(await codes(name, { q }), q).toEqual([]);
    }
    expect(await w.state()).toEqual(before);
  });

  it('TC-R1-107-10 (store) the filter by the parent', async () => {
    expect(await codes('subdivisions', { parent: 'TD1' })).toEqual(['TS11', 'TS12', 'TS19']);
    expect(await codes('police-stations', { parent: 'TS11' })).toEqual(['TP111', 'TP112', 'TP119']);
    expect(await codes('police-stations', { parent: 'ZZ9' })).toEqual([]);
  });

  it('TC-R1-107-11 (store) the filter by the state of the row, and all filters together', async () => {
    expect(await codes('districts', { active: true })).toEqual(['TD1', 'TD2']);
    expect(await codes('districts', { active: false })).toEqual(['TD9']);
    expect(await codes('police-stations', { parent: 'TS11', active: true, q: 'south' })).toEqual([
      'TP112',
    ]);
  });
});

describe('the detail of a row', () => {
  const WB: AddressValues = {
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
  const AS: AddressValues = {
    ...WB,
    stateCode: 'IN-AS',
    districtCode: null,
    districtName: 'Sample District',
    policeStationCode: null,
    policeStationName: 'Sample Town',
  };

  it('TC-R1-107-29 (store) the profile counts', async () => {
    const [c1, c2, c3, c4] = [
      await w.seedAccount(),
      await w.seedAccount(),
      await w.seedAccount(),
      await w.seedAccount(),
    ];
    const address = (id: string, permanent: AddressValues, communication: AddressValues | null) =>
      w.asAdmin((trx) =>
        writeSection(
          trx,
          id,
          0,
          {
            section: 'address',
            values: {
              permanent,
              communicationSameAsPermanent: communication === null,
              communication,
            },
          },
          new Date(),
        ),
      );
    await address(c1, WB, null);
    await address(c2, WB, { ...WB, policeStationCode: 'TP112' });
    await address(c3, AS, { ...WB, districtCode: 'TD2', policeStationCode: 'TP211' });
    // The stored state of residence. C2 has none, as a profile from before R1-93.
    await w.world.guardOff(CENTRAL, async (admin) => {
      await admin.query('update candidate_profile set residence_state_code = null');
      await admin.query(
        "update candidate_profile set residence_state_code = 'IN-WB' where account_id = $1",
        [c1],
      );
      await admin.query(
        "update candidate_profile set residence_state_code = 'IN-AS' where account_id = $1",
        [c3],
      );
      await admin.query(
        "insert into candidate_profile (account_id, version, residence_state_code) values ($1, 1, 'IN-DL')",
        [c4],
      );
    });

    const cases: [MasterList, string, number | null, number | null][] = [
      ['states', 'IN-WB', 3, 2],
      ['states', 'IN-AS', 1, 1],
      ['states', 'IN-DL', 1, 1],
      ['states', 'IN-LD', 0, 0],
      ['districts', 'TD1', 2, null],
      ['districts', 'TD2', 1, null],
      ['subdivisions', 'TS11', 2, null],
      ['subdivisions', 'TS12', 0, null],
      ['police-stations', 'TP111', 2, null],
      ['police-stations', 'TP112', 1, null],
      ['police-stations', 'TP211', 1, null],
      ['police-stations', 'TP121', 0, null],
      ['commissionerates', '17', null, null],
    ];
    for (const [name, code, profiles, residents] of cases) {
      const found = await detail(name, code);
      expect({ code, profiles: found?.profiles, residents: found?.residents }).toEqual({
        code,
        profiles,
        residents,
      });
    }
  });

  it('TC-R1-107-30 (store) the counts of the child rows, the block and the inactive parent', async () => {
    const cases: [MasterList, string, Partial<MasterDetail>][] = [
      [
        'districts',
        'TD1',
        {
          subdivisions: { total: 3, active: 2 },
          policeStations: { total: 5, active: 4 },
          parentInactive: false,
          inactiveBlock: null,
        },
      ],
      [
        'subdivisions',
        'TS11',
        { subdivisions: null, policeStations: { total: 3, active: 2 }, parentInactive: false },
      ],
      ['subdivisions', 'TS91', { parentInactive: true, inactiveBlock: null }],
      [
        'police-stations',
        'TP111',
        { subdivisions: null, policeStations: null, parentInactive: false, inactiveBlock: null },
      ],
      ['police-stations', 'TP191', { parentInactive: true }], // the subdivision is inactive
      ['police-stations', 'TP911', { parentInactive: true }], // the district is inactive
      [
        'commissionerates',
        '17',
        {
          subdivisions: null,
          policeStations: { total: 2, active: 2 },
          parentInactive: false,
          inactiveBlock: 'master_in_use',
        },
      ],
      ['commissionerates', '19', { policeStations: { total: 0, active: 0 }, inactiveBlock: null }],
      [
        'states',
        'IN-WB',
        {
          subdivisions: null,
          policeStations: null,
          parentInactive: false,
          inactiveBlock: 'master_wb_required',
        },
      ],
      ['states', 'IN-AS', { inactiveBlock: null }],
    ];
    for (const [name, code, expected] of cases) {
      const found = await detail(name, code);
      expect(found, code).toMatchObject(expected);
      expect(found?.row, code).toEqual((await list(name)).items.find((row) => row.code === code));
    }
    expect(await detail('districts', 'TD8')).toBeUndefined();
    expect(await detail('districts', 'TS11')).toBeUndefined();
    expect(await detail('districts', 'TD\u00001')).toBeUndefined();
  });
});

describe('the pages of a list', () => {
  it('TC-R1-107-12 (store) each row is on 1 page, in order', async () => {
    const result = await w.load(withP127(w.m0()));
    expect(result.code).toBe(0);
    const pages: string[][] = [];
    let after: string | null = null;
    for (;;) {
      const page = await list('police-stations', { after });
      expect(page.total).toBe(127);
      pages.push(page.items.map((row) => row.code));
      expect(page.more).toBe(pages.length < 3);
      if (!page.more) break;
      after = page.items.at(-1)?.code ?? null;
    }
    expect(pages.map((page) => page.length)).toEqual([50, 50, 27]);
    const all = pages.flat();
    expect(new Set(all).size).toBe(127);
    expect(all).toEqual([...all].sort());

    // The total has the filters, not the cursor. A page that ends at the last row has no more rows.
    const last = await list('police-stations', { q: 'zp', after: 'ZP020', limit: 100 });
    expect(last).toMatchObject({ total: 120, more: false });
    expect(last.items).toHaveLength(100);
    // An add goes into its place in byte order.
    await w.asAdmin((trx) =>
      addMasterRow(trx, 'police-stations', {
        code: 'ZP0015',
        parent: 'TS21',
        commissionerate: null,
        nameEn: 'Sample PS',
        nameBn: 'নমুনা থানা',
      }),
    );
    const next = await list('police-stations', { after: 'ZP001', limit: 1 });
    expect(next.items.map((row) => row.code)).toEqual(['ZP0015']);
    expect(next).toMatchObject({ total: 128, more: true });
  });
});
