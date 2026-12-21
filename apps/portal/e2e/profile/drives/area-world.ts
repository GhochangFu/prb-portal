// The world of the area tests in the browser (R1-87): the fixture `area` on the fixture `upload` of
// upload-world.ts. Before each test it loads the masters M0 plus the master rows of the fixture
// table of the plan (the districts 1, 8, 22, the subdivisions 6, 55, 56, 57, 58, 68 and their
// police stations; 55 and 58 have a Bengali name). It records and publishes the synthetic drive
// t_efr_2024: the drive file packages/drives/test/fixtures/efr_test/v1.json with the window of
// wbp_cons_2024 v1 5 years before (2019), so the drive list of the other tests (T1, T2, T_DOCS,
// T_NOFEE, the edit drives of 2020, the real time) does not show it. The record checks the codes
// of rules.profileAreas against the master tables, so the masters go in first. No file of drives/
// changes. The test data is synthetic.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { readDriveFiles, recordDriveConfig, type DriveFileSet } from '@prb/drive-config';
import { publishForTest } from '@prb/drive-config/test-support';
import { loadMasters } from '@prb/profile';
import type { Page } from '@playwright/test';
import { readState } from '../state';
import { addressBody, type AccountInput } from '../world';
import type { CandValues } from './drives-world';
import { putProfileSection } from './submit-world';
import { expect, test as base } from './upload-world';

export { expect };

export const EFR = 't_efr_2024';
export const EFR_APPLY = `/drives/${EFR}/apply`;
/** The clock of the tests of EFR: in the window of EFR (2019). */
export const T_EFR = '2019-03-10T06:30:00.000Z';
export const EFR_NAME = 'Hill area test drive 2019';
export const EFR_NAME_BN = 'পার্বত্য এলাকা পরীক্ষামূলক ড্রাইভ ২০১৯';

/** P-HILL and P-PLAIN of the test-case file: born 2000-06-15, male, UR, West Bengal. */
export const PA: CandValues = { dob: '2000-06-15', gender: 'male', category: 'UR', state: 'IN-WB' };

/** The permanent address of a profile body (a West Bengal address with the 2 master codes). */
export interface AreaAddress {
  stateCode: string;
  line: string;
  districtCode: string;
  districtName: null;
  policeStationCode: string;
  policeStationName: null;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}

function wbAddress(districtCode: string, policeStationCode: string): AreaAddress {
  return {
    stateCode: 'IN-WB',
    line: '1 Hill Cart Road',
    districtCode,
    districtName: null,
    policeStationCode,
    policeStationName: null,
    postOffice: 'Test Post Office',
    pinCode: '734101',
    railwayStation: 'Test Station',
  };
}

/** P-HILL: district 8, police station 427 Sadar (subdivision 55). */
export const ADDR_HILL = wbAddress('8', '427');
/** P-PLAIN: district 8, police station 433 Khoribari (subdivision 57). */
export const ADDR_PLAIN = wbAddress('8', '433');

interface MasterRow {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  [key: string]: unknown;
}

function row(code: string, nameEn: string, extra: Partial<MasterRow> = {}): MasterRow {
  return { code, nameEn, nameBn: nameEn, active: true, ...extra };
}

// The rows of the fixture table of the plan (as AREA_ROWS of apps/api/test/area-world.ts).
const AREA_ROWS = {
  districts: [row('1', 'South 24 Parganas'), row('8', 'Darjeeling'), row('22', 'Kalimpong')],
  subdivisions: [
    row('6', 'Diamond Harbour Sub-Division', { districtCode: '1' }),
    row('55', 'Darjeeling', { districtCode: '8', nameBn: 'দার্জিলিং' }),
    row('56', 'Kurseong Sub-Division', { districtCode: '8' }),
    row('57', 'Siliguri Sub-Division', { districtCode: '8' }),
    row('58', 'Kalimpong Sub-Division', { districtCode: '22', nameBn: 'কালিম্পং' }),
    row('68', 'Mirik', { districtCode: '8' }),
  ],
  policeStations: [
    row('55', 'Raidighi', { subdivisionCode: '6', commissionerateCode: null }),
    row('427', 'Sadar', { subdivisionCode: '55', commissionerateCode: null }),
    row('434', 'Kurseong', { subdivisionCode: '56', commissionerateCode: null }),
    row('433', 'Khoribari', { subdivisionCode: '57', commissionerateCode: null }),
    row('443', 'Kalimpong', { subdivisionCode: '58', commissionerateCode: null }),
  ],
};

const M0_FILE = new URL(
  '../../../../../packages/profile/test/fixtures/masters-test.json',
  import.meta.url,
);
const EFR_FIXTURE = new URL(
  '../../../../../packages/drives/test/fixtures/efr_test/v1.json',
  import.meta.url,
);

// The dates of wbp_cons_2024 v1, 5 years before. The fixture has no edit window.
const EFR_DATES = {
  opensAt: '2019-03-07T00:00:01+05:30',
  closesAt: '2019-04-05T23:59:59+05:30',
};

export interface Area {
  /** Records and publishes EFR (a second call records nothing). */
  drive(): Promise<void>;
  /** A new account of PA with the permanent address, logged in through page.request. */
  cand(page: Page, address: AreaAddress): Promise<AccountInput>;
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

// The files of version 1 of EFR: the fixture with the code, the rules version, the dates and the
// names of EFR, and 1 test candidate (a hill candidate with no Bengali is eligible).
async function efrFiles(): Promise<DriveFileSet> {
  const root = await mkdtemp(join(tmpdir(), 'prb-e2e-efr-'));
  try {
    const folder = join(root, EFR);
    await mkdir(folder);
    const config = JSON.parse(await readFile(EFR_FIXTURE, 'utf8')) as Record<string, unknown>;
    config.opensAt = EFR_DATES.opensAt;
    config.closesAt = EFR_DATES.closesAt;
    config.driveCode = EFR;
    config.names = { en: EFR_NAME, bn: EFR_NAME_BN };
    (config.rules as Record<string, unknown>).version = `${EFR}.v1`;
    const candidates = {
      formatVersion: 1,
      driveCode: EFR,
      version: 1,
      gapFields: [],
      candidates: [
        {
          id: 'c-hill',
          values: {
            birth_date: '2000-06-15',
            gender: 'M',
            category: 'G',
            domicile_state: '36',
            bengali: false,
            hill_area: true,
          },
          expected: {
            overall: 'eligible',
            ageResult: 'meets',
            bandId: 'all',
            fee: { rowId: 'no_fee', online: 0 },
          },
        },
      ],
    };
    await writeFile(join(folder, 'v1.json'), JSON.stringify(config));
    await writeFile(join(folder, 'v1.candidates.json'), JSON.stringify(candidates));
    const files = await readDriveFiles(join(folder, 'v1.json'), root);
    if (!files.ok) throw new Error(`no files for ${EFR}: ${files.code}`);
    return files.files;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export const test = base.extend<{ area: Area }>({
  area: async ({ drives, connections }, use) => {
    // The fixture `world` (through `drives`) loaded M0 first.
    const m0 = JSON.parse(await readFile(M0_FILE, 'utf8')) as Record<string, MasterRow[]>;
    for (const key of ['districts', 'subdivisions', 'policeStations'] as const) {
      (m0[key] as MasterRow[]).push(...AREA_ROWS[key]);
    }
    await loadMasters(connections.migratorDb, {
      fileText: JSON.stringify(m0),
      reason: 'R1-87 e2e seed',
    });
    const area: Area = {
      async drive() {
        const url = setting('PRB_E2E_MIGRATOR_URL');
        const result = await recordDriveConfig({
          files: await efrFiles(),
          actor: 'staff-0001',
          reason: 'R1-87 e2e seed',
          url,
        });
        if (!result.ok) throw new Error(`record ${EFR}: ${result.code}`);
        const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
        try {
          await publishForTest(db, { driveCode: EFR, version: 1 });
        } finally {
          await db.destroy();
        }
      },
      async cand(page, address) {
        // drives.cand saves the 4 sections with ADDR1; the address then moves to `address`.
        const input = await drives.cand(page, PA);
        await putProfileSection(page, 'address', () => addressBody({ ...address }));
        return input;
      },
    };
    await use(area);
  },
});
