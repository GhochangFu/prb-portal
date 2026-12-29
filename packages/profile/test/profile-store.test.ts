// The profile row of the address section (R1-12, Part 2): the state column, the 2 name columns of
// an address in another state, and the subdivision that the server takes from the police station
// (planner decision P19). On a real PostgreSQL server with the masters of M0, as prb_app.
import { withAdmin } from '@prb/test-world';
import { withAudit } from '@prb/audit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  readAddressMasters,
  readParentNames,
  readProfileRow,
  writeSection,
  type AddressSection,
  type AddressValues,
  type SectionChange,
} from '../src/index.js';
import { CENTRAL, startMastersWorld, type MastersWorld } from './masters-world.js';

let w: MastersWorld;

// The times of the service clock that a write gets (R1-147).
const NOW = new Date('2024-03-10T06:30:00.123Z');
const LATER = new Date('2024-03-10T06:40:00.456Z');

beforeAll(async () => {
  w = await startMastersWorld();
  await w.seed();
});

afterAll(async () => {
  await w.stop();
});

// The addresses of the test-case notes (Part 2b): ADDR1 in West Bengal, ADDR3 in Assam.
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

const ADDRESS_COLUMNS = [
  'state_code',
  'line',
  'district_code',
  'district_name',
  'subdivision_code',
  'police_station_code',
  'police_station_name',
  'post_office',
  'pin_code',
  'railway_station',
] as const;

type Columns = Record<string, unknown>;

// The address section in a transaction of withAudit with a candidate context.
function write(
  accountId: string,
  version: number,
  values: AddressSection,
): Promise<number | undefined> {
  return withAudit(
    w.appDb,
    {
      actorId: accountId,
      actorRole: 'candidate',
      action: 'profile.address_update',
      objectType: 'candidate_profile',
      objectId: accountId,
      ip: '203.0.113.7',
    },
    (trx) => writeSection(trx, accountId, version, { section: 'address', values }, NOW),
  );
}

// The 21 address columns of the row (perm_*, comm_same_as_perm, comm_*).
async function columns(accountId: string): Promise<Columns> {
  return withAdmin(w.world, CENTRAL, async (admin) => {
    const result = await admin.query<Columns>(
      'select * from candidate_profile where account_id = $1',
      [accountId],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no profile row');
    const out: Columns = { comm_same_as_perm: row.comm_same_as_perm };
    for (const prefix of ['perm_', 'comm_']) {
      for (const column of ADDRESS_COLUMNS) out[prefix + column] = row[prefix + column];
    }
    return out;
  });
}

function prefixed(prefix: 'perm_' | 'comm_', values: Partial<Columns>): Columns {
  const out: Columns = {};
  for (const column of ADDRESS_COLUMNS) out[prefix + column] = values[column] ?? null;
  return out;
}

const ADDR1_COLUMNS = {
  state_code: 'IN-WB',
  line: ADDR1.line,
  district_code: 'TD1',
  subdivision_code: 'TS11',
  police_station_code: 'TP111',
  post_office: ADDR1.postOffice,
  pin_code: ADDR1.pinCode,
  railway_station: ADDR1.railwayStation,
};
const ADDR3_COLUMNS = {
  state_code: 'IN-AS',
  line: ADDR3.line,
  district_name: 'Sample District',
  police_station_name: 'Sample Town',
  post_office: ADDR3.postOffice,
  pin_code: ADDR3.pinCode,
  railway_station: ADDR3.railwayStation,
};

describe('the address of the profile row', () => {
  let first: string;

  it('TC-R1-12-42 (row) the first address save writes the state and the subdivision', async () => {
    first = await w.seedAccount();
    expect(
      await write(first, 0, {
        permanent: ADDR1,
        communicationSameAsPermanent: true,
        communication: null,
      }),
    ).toBe(1);
    expect(await columns(first)).toStrictEqual({
      comm_same_as_perm: true,
      ...prefixed('perm_', ADDR1_COLUMNS),
      ...prefixed('comm_', {}),
    });
    const row = await readProfileRow(w.appDb, first);
    expect(row?.permanent).toStrictEqual(ADDR1);
    expect(row?.communication).toBeNull();
  });

  it('TC-R1-12-87 (row) the subdivision follows the police station', async () => {
    const before = await withAdmin(w.world, CENTRAL, async (admin) => {
      const result = await admin.query<{ id: string }>(
        'select coalesce(max(id), 0)::text as id from audit_change',
      );
      return result.rows[0]?.id ?? '0';
    });
    expect(
      await write(first, 1, {
        permanent: { ...ADDR1, policeStationCode: 'TP121' },
        communicationSameAsPermanent: true,
        communication: null,
      }),
    ).toBe(2);
    const row = await columns(first);
    expect(row.perm_subdivision_code).toBe('TS12');
    expect(row.perm_police_station_code).toBe('TP121');
    const changes = await withAdmin(w.world, CENTRAL, async (admin) => {
      const result = await admin.query<{
        operation: string;
        old_row: Columns;
        new_row: Columns;
      }>(
        "select operation, old_row, new_row from audit_change where id > $1::bigint and table_name = 'candidate_profile' order by id",
        [before],
      );
      return result.rows;
    });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.operation).toBe('UPDATE');
    expect(changes[0]?.old_row.perm_subdivision_code).toBe('TS11');
    expect(changes[0]?.new_row.perm_subdivision_code).toBe('TS12');
  });

  it('TC-R1-12-84 (row) an address in another state has names and no codes', async () => {
    const id = await w.seedAccount();
    expect(
      await write(id, 0, {
        permanent: ADDR3,
        communicationSameAsPermanent: true,
        communication: null,
      }),
    ).toBe(1);
    expect(await columns(id)).toStrictEqual({
      comm_same_as_perm: true,
      ...prefixed('perm_', ADDR3_COLUMNS),
      ...prefixed('comm_', {}),
    });
    expect((await readProfileRow(w.appDb, id))?.permanent).toStrictEqual(ADDR3);
    // R1-93: the first address stores the state of residence; the database refuses another
    // permanent state for the row (candidate_profile_residence_state_check), so the address in
    // West Bengal with a communication address in another state is the row of a 2nd account.
    expect((await readProfileRow(w.appDb, id))?.residenceStateCode).toBe('IN-AS');
    const id2 = await w.seedAccount();
    expect(
      await write(id2, 0, {
        permanent: ADDR1,
        communicationSameAsPermanent: false,
        communication: ADDR3,
      }),
    ).toBe(1);
    expect(await columns(id2)).toStrictEqual({
      comm_same_as_perm: false,
      ...prefixed('perm_', ADDR1_COLUMNS),
      ...prefixed('comm_', ADDR3_COLUMNS),
    });
    const row = await readProfileRow(w.appDb, id2);
    expect(row?.permanent).toStrictEqual(ADDR1);
    expect(row?.communication).toStrictEqual(ADDR3);

    expect(await readAddressMasters(w.appDb, ADDR3)).toStrictEqual({
      state: { code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম', active: true },
      district: null,
      subdivision: null,
      policeStation: null,
    });
    expect(await readAddressMasters(w.appDb, ADDR1)).toStrictEqual({
      state: { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true },
      district: {
        code: 'TD1',
        nameEn: 'Paschim Bardhaman',
        nameBn: 'পশ্চিম বর্ধমান',
        active: true,
      },
      subdivision: { code: 'TS11', nameEn: 'Asansol Sadar', nameBn: 'আসানসোল সদর', active: true },
      policeStation: {
        code: 'TP111',
        nameEn: 'Asansol (North)',
        nameBn: 'আসানসোল (উত্তর)',
        active: true,
      },
    });
  });
});

describe('the parents of the duplicate check', () => {
  it('TC-R1-08-04 (profile) readParentNames gives the names of the parents of the accounts that have one', async () => {
    const withFather = await w.seedAccount();
    const nullFather = await w.seedAccount();
    const noProfile = await w.seedAccount();
    await withAudit(
      w.appDb,
      {
        actorId: withFather,
        actorRole: 'candidate',
        action: 'profile.personal_update',
        objectType: 'candidate_profile',
        objectId: withFather,
        ip: '203.0.113.7',
      },
      (trx) =>
        writeSection(
          trx,
          withFather,
          0,
          {
            section: 'personal',
            values: {
              fatherName: 'SUBRATA MONDAL',
              motherName: 'MITA MONDAL',
              gender: 'female',
              category: 'UR',
              maritalStatus: 'unmarried',
              husbandName: null,
              religion: null,
              religionOther: null,
              community: null,
              obcCommunity: null,
            },
          },
          NOW,
        ),
    );
    expect(
      await write(nullFather, 0, {
        permanent: ADDR1,
        communicationSameAsPermanent: true,
        communication: null,
      }),
    ).toBe(1);
    expect((await readProfileRow(w.appDb, nullFather))?.fatherName).toBeNull();

    const parents = await readParentNames(w.appDb, [withFather, nullFather, noProfile]);
    expect(parents).toStrictEqual(
      new Map([[withFather, { fatherName: 'SUBRATA MONDAL', motherName: 'MITA MONDAL' }]]),
    );
    expect(await readParentNames(w.appDb, [])).toStrictEqual(new Map());
  });
});

describe('the legacy fields of the profile row (R1-61)', () => {
  it('R1-61 Task 2 the personal write and the education write keep the new columns and keys', async () => {
    const account = await w.seedAccount();
    const audit = {
      actorId: account,
      actorRole: 'candidate' as const,
      action: 'profile.personal_update',
      objectType: 'candidate_profile',
      objectId: account,
      ip: '203.0.113.7',
    };
    const values = {
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female' as const,
      category: 'SC' as const,
      maritalStatus: 'married' as const,
      husbandName: 'RAHUL DAS',
      religion: 'other' as const,
      religionOther: 'Sarna',
      community: 'rajbansi' as const,
      obcCommunity: null,
    };
    expect(
      await withAudit(w.appDb, audit, (trx) =>
        writeSection(trx, account, 0, { section: 'personal', values }, NOW),
      ),
    ).toBe(1);
    expect(await readProfileRow(w.appDb, account)).toMatchObject({
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
      religion: 'other',
      religionOther: 'Sarna',
      community: 'rajbansi',
    });
    const unmarried = {
      ...values,
      maritalStatus: 'unmarried' as const,
      husbandName: null,
      religion: 'hinduism' as const,
      religionOther: null,
      community: null,
    };
    expect(
      await withAudit(w.appDb, audit, (trx) =>
        writeSection(trx, account, 1, { section: 'personal', values: unmarried }, LATER),
      ),
    ).toBe(2);
    expect(await readProfileRow(w.appDb, account)).toMatchObject({
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: 'hinduism',
      religionOther: null,
      community: null,
    });
    const items = [
      {
        level: 'madhyamik' as const,
        board: 'WBBSE',
        year: 2019,
        rollNumber: null,
        marks: 78.25,
        grade: null,
      },
      {
        level: 'higher_secondary' as const,
        board: 'WBCHSE',
        year: 2021,
        rollNumber: null,
        marks: null,
        grade: 'A+',
      },
    ];
    await withAudit(w.appDb, audit, (trx) =>
      writeSection(trx, account, 2, { section: 'education', items }, LATER),
    );
    expect((await readProfileRow(w.appDb, account))?.education).toStrictEqual(items);
  });
});

describe('the time of a write (R1-147)', () => {
  it('TC-R1-147-23 a first save and a later save of each section store the given time', async () => {
    const changes: SectionChange[] = [
      {
        section: 'personal',
        values: {
          fatherName: 'SUBRATA MONDAL',
          motherName: 'MITA MONDAL',
          gender: 'female',
          category: 'UR',
          maritalStatus: 'unmarried',
          husbandName: null,
          religion: null,
          religionOther: null,
          community: null,
          obcCommunity: null,
        },
      },
      {
        section: 'address',
        values: { permanent: ADDR1, communicationSameAsPermanent: true, communication: null },
      },
      { section: 'education', items: [] },
      { section: 'languages', items: [] },
      { section: 'aadhaar', value: null },
    ];
    for (const change of changes) {
      const account = await w.seedAccount();
      const save = (version: number, now: Date): Promise<number | undefined> =>
        withAudit(
          w.appDb,
          {
            actorId: account,
            actorRole: 'candidate',
            action: 'profile.update',
            objectType: 'candidate_profile',
            objectId: account,
            ip: '203.0.113.7',
          },
          (trx) => writeSection(trx, account, version, change, now),
        );
      expect(await save(0, NOW), change.section).toBe(1);
      expect((await readProfileRow(w.appDb, account))?.updatedAt, change.section).toEqual(NOW);
      expect(await save(1, LATER), change.section).toBe(2);
      expect((await readProfileRow(w.appDb, account))?.updatedAt, change.section).toEqual(LATER);
    }
  });
});
