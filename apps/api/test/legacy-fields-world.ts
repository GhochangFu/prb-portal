// The world of the profile tests of R1-61 (legacy fields): the rows OLD and FULL of the test-case
// file written with SQL, the body PIN and the request PP. It uses the world of profile-world.ts.
// The rows are written with the triggers off (a test seed, not a change of the portal), so they
// add no audit row.
import type { ApiApp, Row } from './account-world.js';
import { ADDR1, type ProfileWorld } from './profile-world.js';
import { P1, P2 } from './account-world.js';
import type request from 'supertest';

const CENTRAL = 'prb_central';

// The 9 keys of the body of the personal details (the input of checkPersonal).
export interface PersonalBody {
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
  maritalStatus: string | null;
  husbandName: string | null;
  religion: string | null;
  religionOther: string | null;
  community: string | null;
}

// An item of the education list of the body.
export interface EducationBodyItem {
  level: string;
  board: string;
  year: number;
  rollNumber: string | null;
  marks: number | null;
  grade: string | null;
}

// The address body: ADDR1 plus the confirmation of the state.
export interface AddressBody {
  version?: number;
  permanent: typeof ADDR1 | Record<string, unknown>;
  confirmPermanentStateCode: string | null;
  communicationSameAsPermanent: boolean;
  communication: null;
}

// What FULL adds to OLD, and what a test can change in the row.
export interface FullValues {
  version: number;
  category: string;
  maritalStatus: string | null;
  husbandName: string | null;
  religion: string | null;
  religionOther: string | null;
  community: string | null;
  marks0: number | null;
  grade0: string | null;
  marks1: number | null;
  grade1: string | null;
}

// The texts of the conventions.
export const X30 = 'A'.repeat(30);
export const X31 = 'A'.repeat(31);
export const N45 = 'A'.repeat(45);
export const N46 = 'A'.repeat(46);

// The input of checkPersonal of the test-case file.
export const PIN: PersonalBody = {
  fatherName: 'Subrata Mondal',
  motherName: 'Mita Mondal',
  gender: 'female',
  category: 'OBC',
  maritalStatus: 'unmarried',
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
};

// The education items of OLD: no marks key and no grade key in the stored jsonb.
export const OLD_EDUCATION = [
  { level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null },
  { level: 'higher_secondary', board: 'WBCHSE', year: 2021, rollNumber: null },
];

// The same items in the form of a request body (marks and grade are null).
export const OLD_ITEMS: EducationBodyItem[] = OLD_EDUCATION.map((item) => ({
  ...item,
  marks: null,
  grade: null,
}));

const OLD_VALUES: FullValues = {
  version: 5,
  category: 'OBC',
  maritalStatus: null,
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
  marks0: null,
  grade0: null,
  marks1: null,
  grade1: null,
};

// Writes the row of the account: any old row is deleted first. The columns of R1-12 are the same
// for OLD and FULL. The subdivision TS11 is the one of the police station TP111.
async function writeRow(
  world: ProfileWorld,
  accountId: string,
  values: FullValues,
  withNew: boolean,
): Promise<void> {
  const education = [
    withNew
      ? { ...OLD_EDUCATION[0], marks: values.marks0, grade: values.grade0 }
      : OLD_EDUCATION[0],
    withNew
      ? { ...OLD_EDUCATION[1], marks: values.marks1, grade: values.grade1 }
      : OLD_EDUCATION[1],
  ];
  const languages = [{ language: 'bengali', ability: 'read_write_speak' }];
  await world.pg.guardOff(CENTRAL, async (admin) => {
    await admin.query('delete from public.candidate_profile where account_id = $1', [accountId]);
    await admin.query(
      `insert into public.candidate_profile (account_id, version, father_name, mother_name, gender,
         category, marital_status, husband_name, religion, religion_other, community,
         perm_state_code, perm_line, perm_district_code, perm_subdivision_code,
         perm_police_station_code, perm_post_office, perm_pin_code, perm_railway_station,
         comm_same_as_perm, education, languages)
       values ($1, $2, 'SUBRATA MONDAL', 'MITA MONDAL', 'female', $3, $4, $5, $6, $7, $8,
         'IN-WB', '12/3 Station Road, Ushagram', 'TD1', 'TS11', 'TP111', 'Ushagram', '713303',
         'Asansol Junction', true, $9::jsonb, $10::jsonb)`,
      [
        accountId,
        values.version,
        values.category,
        values.maritalStatus,
        values.husbandName,
        values.religion,
        values.religionOther,
        values.community,
        JSON.stringify(education),
        JSON.stringify(languages),
      ],
    );
  });
}

// Writes the row OLD of the test-case file with SQL: only the R1-12 columns, version 5.
export function seedOld(world: ProfileWorld, accountId: string): Promise<void> {
  return writeRow(world, accountId, OLD_VALUES, false);
}

// Writes FULL: OLD plus the new values, with the changes of `changes`.
export function seedFull(
  world: ProfileWorld,
  accountId: string,
  changes: Partial<FullValues> = {},
): Promise<void> {
  return writeRow(
    world,
    accountId,
    {
      ...OLD_VALUES,
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
      marks0: 78.25,
      grade1: 'A+',
      ...changes,
    },
    true,
  );
}

// The cookie of the session of each account that a test started with startAccount.
const COOKIES = new WeakMap<ProfileWorld, { a1?: string; a2?: string }>();

export interface Started {
  c: ApiApp;
  id: string;
  cookie: string;
}

// PA (A1) or PB (A2) with a session on a new app. The cookie is the one of PP.
export async function startAccount(world: ProfileWorld, who: 'a1' | 'a2' = 'a1'): Promise<Started> {
  const account = who === 'a1' ? await world.seedA1() : await world.seedA2();
  const c = await world.c();
  const cookie =
    who === 'a1' ? await world.login(c, '9876500001', P1) : await world.login(c, '9876500002', P2);
  COOKIES.set(world, { ...COOKIES.get(world), [who]: cookie });
  return { c, id: account.id, cookie };
}

// PUT /candidate/v1/profile/personal with the session of PA, body { version, ...PIN, ...changes }.
export function PP(
  world: ProfileWorld,
  version: number,
  changes: Partial<PersonalBody> = {},
): Promise<request.Response> {
  const cookie = COOKIES.get(world)?.a1;
  if (cookie === undefined) throw new Error('startAccount was not called');
  return world.put('personal', cookie, { version, ...PIN, ...changes });
}

// ADDR1 plus the confirmation of the state.
export function ADDRC(code: string | null): AddressBody {
  return {
    permanent: ADDR1,
    confirmPermanentStateCode: code,
    communicationSameAsPermanent: true,
    communication: null,
  };
}

// The stored jsonb of the education column, as JSON text of the item at an index and a key.
export async function educationType(
  world: ProfileWorld,
  accountId: string,
  index: number,
  key: string,
): Promise<string | null> {
  return world.central(async (client) => {
    const result = await client.query<{ kind: string | null }>(
      'select jsonb_typeof(education -> $2::int -> $3::text) as kind from candidate_profile where account_id = $1',
      [accountId, index, key],
    );
    return result.rows[0]?.kind ?? null;
  });
}

// The row of the account as the world reads it.
export async function rowOf(world: ProfileWorld, accountId: string): Promise<Row> {
  const row = await world.profileRow(accountId);
  if (row === undefined) throw new Error('no profile row');
  return row;
}
