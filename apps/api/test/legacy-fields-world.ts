// The world of the profile tests of R1-61 (legacy fields): the rows OLD and FULL of the test-case
// file written with SQL, the body PIN and the request PP. It uses the world of profile-world.ts.
// Task 8 adds the helpers of the submit tests (W2 published as version 2, a complete draft).
// The rows are written with the triggers off (a test seed, not a change of the portal), so they
// add no audit row.
import { join } from 'node:path';
import type { DraftView } from '@prb/application';
import { DEFAULT_DRIVES_ROOT, readDriveFiles, recordDriveConfig } from '@prb/drive-config';
import { publishForTest } from '@prb/drive-config/test-support';
import { F1 } from '@prb/files/test-support';
import type request from 'supertest';
import { expect } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import { P1, P2 } from './account-world.js';
import { DECL } from './declaration-world.js';
import { EDU_B, SVC_N } from './draft-world.js';
import { bare, publishDb } from './drive-list-world.js';
import { ADDR1, type ProfileWorld } from './profile-world.js';
import { B0, SIGNATURE, countsOf, draftRow, saveSection, start, up } from './submit-world.js';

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
  obcCommunity: string | null;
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
  obcCommunity: string | null;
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
  obcCommunity: 'kurmi',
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
  obcCommunity: 'kurmi',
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
      "insert into public.candidate_profile (account_id, created_at, updated_at, version, father_name, mother_name, gender, category, marital_status, husband_name, religion, religion_other, community, perm_state_code, perm_line, perm_district_code, perm_subdivision_code, perm_police_station_code, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, education, languages, obc_community) values ($1, '2024-01-01T00:00:00Z', '2024-01-01T00:00:00Z', $2, 'SUBRATA MONDAL', 'MITA MONDAL', 'female', $3, $4, $5, $6, $7, $8, 'IN-WB', '12/3 Station Road, Ushagram', 'TD1', 'TS11', 'TP111', 'Ushagram', '713303', 'Asansol Junction', true, $9::jsonb, $10::jsonb, $11)",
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
        // R1-142: only OBC has an OBC community (a check of the table).
        values.category === 'OBC' ? values.obcCommunity : null,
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

// ---------------------------------------------------------------------------------------------
// R1-61 Task 8: D5 at the final submit, the v2 checklist and the draft view. The worlds of
// submit-world.ts (the files world: drives, drafts, uploads) with the rows OLD and FULL above.

/** The world of the submit tests (useSubmitWorld). */
export type SubmitWorld = ProfileWorld;

/** DBW of the test-case file. */
export const DBW = 'wbp_cons_2024';

/** SUB of the test-case file. `submit` of submit-world.ts sends to it. */
export const SUB = '/candidate/v1/drives/wbp_cons_2024/application/submit';

/** The 17 boxes of W2 with community and the registration number: the 15 IDs, photo, signature. */
export const W2_BOXES = [
  'name',
  'father_name',
  'mother_name',
  'gender',
  'category',
  'birth_date',
  'service_group',
  'perm_district',
  'perm_police_station',
  'perm_post_office',
  'perm_pin_code',
  'msp',
  'community',
  'nco',
  'nco_registration_no',
  'photo',
  'signature',
];

/** An account of a test: the app, the account ID, the cookie of its session, its login. */
export interface Account extends Started {
  mobile: string;
  password: string;
}

/** A new account of PA (ANANYA MONDAL, 2003-08-14) with the row OLD, or FULL with changes. */
export async function legacyAccount(
  world: SubmitWorld,
  c: ApiApp,
  row: 'old' | Partial<FullValues>,
): Promise<Account> {
  const made = await bare(world, c, '2003-08-14');
  if (row === 'old') await seedOld(world, made.id);
  else await seedFull(world, made.id, row);
  return { c, id: made.id, cookie: made.cookie, mobile: made.mobile, password: made.password };
}

/** DBW with W2 recorded and published as version 2 (as `drive-config record` and the publish). */
export async function publishW2(world: SubmitWorld): Promise<void> {
  const files = await readDriveFiles(
    join(DEFAULT_DRIVES_ROOT, DBW, 'v2.json'),
    DEFAULT_DRIVES_ROOT,
  );
  if (!files.ok) throw new Error(`no files for W2: ${files.code}`);
  const result = await recordDriveConfig({
    files: files.files,
    actor: 'staff-0001',
    reason: 'R1-61 test seed',
    url: world.pg.migratorUrl,
  });
  if (!result.ok) throw new Error(`record W2: ${result.code}`);
  await publishForTest(publishDb(), { driveCode: DBW, version: 2 });
}

/**
 * A complete draft of DBW on the current version: the start, each form section (personal: on a
 * form with criminal_case, govt_employed and criminal_case false; service SVC_N; education
 * EDU_B), the photo and the signature, the 2 upload declarations. `values` changes the value of a
 * field in its section. The account and the draft version.
 */
export async function completeDraft(
  account: Account,
  values: Record<string, unknown> = {},
): Promise<Account & { version: number }> {
  const { c, cookie } = account;
  const res = await start(c, cookie, DBW);
  expect(res.status, res.text).toBe(201);
  const view = res.body as DraftView;
  const fieldOf = (id: string) => view.form.fields.find((field) => field.id === id);
  const sections: Record<string, Record<string, unknown>> = {
    personal:
      fieldOf('criminal_case') === undefined ? {} : { govt_employed: false, criminal_case: false },
    service: { ...SVC_N },
    education: { ...EDU_B },
  };
  for (const [id, value] of Object.entries(values)) {
    const field = fieldOf(id);
    if (field === undefined) throw new Error(`no field ${id}`);
    sections[field.section] = { ...sections[field.section], [id]: value };
  }
  let version = view.version;
  for (const section of view.form.sections) {
    const saved = await saveSection(
      c,
      cookie,
      DBW,
      section.id,
      version,
      sections[section.id] ?? {},
    );
    expect(saved.status, `${section.id} ${saved.text}`).toBe(200);
    version = (saved.body as { version: number }).version;
  }
  for (const [slot, file] of [
    ['photo', F1],
    ['signature', SIGNATURE],
  ] as const) {
    const done = await up(c, cookie, DBW, slot, file);
    expect(done.status, `${slot} ${done.text}`).toBe(200);
    version = (done.body as { version: number }).version;
  }
  for (const id of ['photo', 'signature'] as const) {
    const ticked = await DECL(c, cookie, DBW, id, {
      version,
      textVersion: 1,
      lang: 'en',
      ticked: true,
    });
    expect(ticked.status, `${id} ${ticked.text}`).toBe(200);
    version = (ticked.body as { version: number }).version;
  }
  return { ...account, version };
}

/** The body of SUB: B0 with the version and a checklist. */
export function subBody(version: number, checklist: readonly string[]): Record<string, unknown> {
  return { ...B0(version), checklist: [...checklist] };
}

/** The profile view of an account (GET /candidate/v1/profile). */
export async function profileView(
  world: SubmitWorld,
  cookie: string,
): Promise<Record<string, unknown> & { version: number }> {
  const res = await world.getProfile(cookie);
  expect(res.status, res.text).toBe(200);
  return res.body as Record<string, unknown> & { version: number };
}

/**
 * The candidate completes the profile of TC-R1-61-57: PP with `married`, `Rahul Das`, `hinduism`,
 * community null; then PUT education with marks 78.25 on item 0 and grade A+ on item 1.
 */
export async function completeProfile(world: SubmitWorld, cookie: string): Promise<void> {
  const personal = await world.put('personal', cookie, {
    version: (await profileView(world, cookie)).version,
    ...PIN,
    maritalStatus: 'married',
    husbandName: 'Rahul Das',
    religion: 'hinduism',
  });
  expect(personal.status, personal.text).toBe(200);
  const education = await world.put('education', cookie, {
    version: (await profileView(world, cookie)).version,
    items: [
      { ...OLD_ITEMS[0], marks: 78.25 },
      { ...OLD_ITEMS[1], grade: 'A+' },
    ],
  });
  expect(education.status, education.text).toBe(200);
}

/**
 * A refused request: the status and the exact body; the counts of application, summary_outbox,
 * the audit rows and the draft version of DBW do not change; the draft is not marked.
 */
export async function refusedWith(
  world: SubmitWorld,
  account: { id: string },
  run: () => Promise<request.Response>,
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const counts = await countsOf(world, DBW, account.id);
  const res = await run();
  expect(res.status, res.text).toBe(status);
  expect(res.body).toStrictEqual({ error, ...extra, requestId: res.headers['x-request-id'] });
  expect(await countsOf(world, DBW, account.id)).toStrictEqual(counts);
  const draft = await draftRow(world, DBW, account.id);
  if (draft !== undefined) expect(draft.submitted_at).toBeNull();
}
