// The world of the R1-87 tests (drive rules read the permanent district and subdivision of the
// profile): the submit world of R1-16 (1 S3 store for each test file) with the master rows of the
// fixture table of the plan (added to M0 before each test) and the test drive t_efr_2024, which
// has the rules of the fixture packages/drives/test/fixtures/efr_test/v1.json, the window of
// wbp_cons_2024 v1 and the clock T1. No file of drives/ changes. The master rows are synthetic
// copies of a few rows of masters/v1.json (the codes and the English names of the fixture table).
import { readFileSync } from 'node:fs';
import type { DraftView } from '@prb/application';
import type request from 'supertest';
import { expect } from 'vitest';
import type { ApiApp } from './account-world.js';
import { bare, personal } from './drive-list-world.js';
import { EDU1, LANG1, type MastersFileRow, type ProfileWorld } from './profile-world.js';
import { testDrive } from './files-world.js';
import { fillDraft, readDraft, type Cand } from './submit-world.js';

export const EFR = 't_efr_2024';

type JsonObject = Record<string, unknown>;

/** The permanent address of a profile body. */
export interface AddressBody {
  stateCode: string;
  line: string;
  districtCode: string | null;
  districtName: string | null;
  policeStationCode: string | null;
  policeStationName: string | null;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}

const FIXTURE = new URL('../../../packages/drives/test/fixtures/efr_test/v1.json', import.meta.url);

function row(code: string, nameEn: string, extra: Partial<MastersFileRow> = {}): MastersFileRow {
  return { code, nameEn, nameBn: nameEn, active: true, ...extra };
}

/** The district, subdivision and police station rows of the fixture table of the plan. */
export const AREA_ROWS = {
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
    // A made-up station of the subdivision Mirik (the code is not a code of masters/v1.json).
    row('T681', 'Mirik Test', { subdivisionCode: '68', commissionerateCode: null }),
  ],
};

/** M0 plus the master rows of the fixture table, loaded as prb_migrator. */
export async function seedAreaMasters(w: ProfileWorld): Promise<void> {
  const file = w.m0();
  file.districts.push(...AREA_ROWS.districts);
  file.subdivisions.push(...AREA_ROWS.subdivisions);
  file.policeStations.push(...AREA_ROWS.policeStations);
  await w.loadFile(file, 'R1-87 test seed');
}

/** The JSON of the fixture efr_test. */
export function efrFixture(): JsonObject {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as JsonObject;
}

/** The edit of testDrive for t_efr_2024: the rules and the facts of the fixture, then `edit`. */
export function efrEdit(edit?: (config: JsonObject) => void): (config: JsonObject) => void {
  return (config) => {
    const fixture = efrFixture();
    for (const key of ['rules', 'ageReferenceDate', 'esahaj', 'previewChecklist']) {
      config[key] = fixture[key];
    }
    if (Object.hasOwn(fixture, 'editWindow')) config.editWindow = fixture.editWindow;
    else Reflect.deleteProperty(config, 'editWindow');
    (config.rules as JsonObject).version = `${String(config.driveCode)}.v1`;
    edit?.(config);
  };
}

/** The drive t_efr_2024 (version 1, published). */
export function efrDrive(w: ProfileWorld, edit?: (config: JsonObject) => void): Promise<void> {
  return testDrive(w, EFR, efrEdit(edit));
}

function wbAddress(districtCode: string, policeStationCode: string): AddressBody {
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

/** P-HILL: district 8, police station 427 (subdivision 55). */
export const ADDR_HILL = wbAddress('8', '427');
/** P-PLAIN: district 8, police station 433 (subdivision 57). */
export const ADDR_PLAIN = wbAddress('8', '433');
/** P-OTHER: Assam, with the free-text names of a hill place. */
export const ADDR_OTHER: AddressBody = {
  stateCode: 'IN-AS',
  line: '45 Lake View Road',
  districtCode: null,
  districtName: 'Darjeeling',
  policeStationCode: null,
  policeStationName: 'Darjeeling',
  postOffice: 'Sample Town',
  pinCode: '781001',
  railwayStation: 'Sample Town Halt',
};

function addressBody(address: AddressBody): JsonObject {
  return {
    permanent: address,
    confirmPermanentStateCode: address.stateCode,
    communicationSameAsPermanent: true,
    communication: null,
  };
}

/** An account born 2000-06-15, male, UR, with the profile sections; `null`: no address. */
export async function areaCand(
  w: ProfileWorld,
  c: ApiApp,
  address: AddressBody | null,
): Promise<Cand> {
  const made = await bare(w, c, '2000-06-15');
  const steps: [Parameters<ProfileWorld['put']>[0], JsonObject][] = [
    ['personal', personal('male', 'UR')],
    ...(address === null ? [] : [['address', addressBody(address)] as ['address', JsonObject]]),
    ['education', { items: EDU1 }],
    ['languages', { items: LANG1 }],
  ];
  for (const [version, [section, body]] of steps.entries()) {
    const res = await w.put(section, made.cookie, { version, ...body });
    expect(res.status, `${section} ${res.text}`).toBe(200);
  }
  return made;
}

/** Starts the draft, saves `personal` with { bengali }, checks the photo and the signature and
 *  ticks the 2 upload declarations. The version of the draft. */
export async function fillEfr(
  c: ApiApp,
  made: Cand,
  bengali: boolean,
): Promise<{ version: number }> {
  const { version } = await fillDraft(c, made, EFR, [['personal', { bengali }]]);
  return { version };
}

/** PUT the permanent address with the current profile version. */
export async function moveAddress(
  w: ProfileWorld,
  made: Cand,
  address: AddressBody,
): Promise<request.Response> {
  const profile = await w.getProfile(made.cookie);
  expect(profile.status, profile.text).toBe(200);
  const version = (profile.body as { version: number }).version;
  return w.put('address', made.cookie, { version, ...addressBody(address) });
}

/** The submit body of a draft of t_efr_2024: the boxes of the checklist of the current view (B0 of
 *  R1-16 with the checklist of the drive). */
export async function efrBody(
  c: ApiApp,
  cookie: string,
  version: number,
): Promise<Record<string, unknown>> {
  const res = await readDraft(c, cookie, EFR);
  expect(res.status, res.text).toBe(200);
  const checklist = (res.body as DraftView).checklist.map((item) => item.id);
  return { version, checklist, declaration: true, place: 'Kolkata' };
}
