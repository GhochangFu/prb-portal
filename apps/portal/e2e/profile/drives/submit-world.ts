// The shared values and helpers of the preview and final submit tests in the browser (R1-16): the
// draft D4 (D3, the 2 files checked and the 2 upload declarations ticked), the draft D4s of
// wbp_si_2024, the fill of the preview, the submit through page.request, the application rows of a
// drive database, and the removal of the address of a profile (P1i). The test data is synthetic.
import { checklistDigestOf, type DraftView } from '@prb/application/form';
import { J } from '@prb/files/test-support';
import type { Locator, Page } from '@playwright/test';
import pg from 'pg';
import { readState } from '../state';
import { ADDR1, ADDR2, EDU1, ORIGIN, type AccountInput, type Row } from '../world';
import { SVC_H, type Apply } from './apply-world';
import type { CandValues, Drives } from './drives-world';
import { EDUCATION, W, draftD3 } from './layout-world';
import { tickByApi } from './legacy-world';
import { DBW, P1, expect, type Upload } from './upload-world';

export const PREVIEW = `${W}?section=preview`;
export const CONF = `${W}?section=submitted`;
export const S = `/candidate/v1/drives/${DBW}/application/submit`;
export const SI = 'wbp_si_2024';
export const SI_PREVIEW = `/drives/${SI}/apply?section=preview`;
/** The label of the first option of post_option of wbp_si_2024. */
export const SI_POST = 'SI (UB)';

/** The texts of the 7 boxes of the checklist of D4 (TC-R1-16-15). */
export const CHECKS = [
  'My name is ANANYA MONDAL',
  'My date of birth is 15 June 1995',
  'My gender is Male',
  'My category is General',
  'My state of domicile is West Bengal',
  'I have checked my uploaded and cropped photo',
  'I have checked my uploaded and cropped signature',
] as const;

/** The 2 files of D4: a photo of 138 x 177 and a signature of 350 x 90, inside the KB limits.
 *  Then the 2 upload declarations of R1-60 (the submit needs them; owner decision 2026-12-15). */
export async function bothFiles(page: Page, upload: Upload, code: string): Promise<void> {
  expect((await upload.apiUpload(page, 'photo', J(138, 177, 20480), code)).status()).toBe(200);
  expect((await upload.apiUpload(page, 'signature', J(350, 90, 15360), code)).status()).toBe(200);
  expect((await tickByApi(page, 'photo', code)).status()).toBe(200);
  expect((await tickByApi(page, 'signature', code)).status()).toBe(200);
}

/** The answers of the new required fields of version 2 in the personal section (R1-61). */
export const V2_PERSONAL = { govt_employed: false, criminal_case: false };

/** The checklist texts of the preview of `DBW` on version 2 for P3 with ADDR1 (TC-R1-61-125). */
const V2_HEAD: (string | RegExp)[] = [
  'My name is ANANYA MONDAL',
  "My father's name is SUBRATA MONDAL",
  "My mother's name is MITA MONDAL",
  'My gender is Female',
  'My category is General',
  'My date of birth is 15 June 1998',
];
const V2_ADDRESS: (string | RegExp)[] = [
  /^My permanent district is \S.*/,
  /^My permanent police station is \S.*/,
  'My permanent post office is Ushagram',
  'My permanent PIN code is 713303',
];
const V2_FILES = [CHECKS[5], CHECKS[6]];
// The msp box of v2 has its own text (P22, ruling of 2026-12-17).
const MSP_BOX_NO = 'I am a Meritorious Sports Person: No';
/** TC-R1-61-124 (a): 15 boxes, no community and no registration number. */
export const CHECKS_V2_15: (string | RegExp)[] = [
  ...V2_HEAD,
  'My service group is Home Guard',
  ...V2_ADDRESS,
  MSP_BOX_NO,
  'I belong to the exempted category: No',
  ...V2_FILES,
];
/** TC-R1-61-124 (b): 17 boxes, community Garwali and nco Yes with the number NCO/123. */
export const CHECKS_V2_17: (string | RegExp)[] = [
  ...V2_HEAD,
  'My service group is Home Guard',
  ...V2_ADDRESS,
  MSP_BOX_NO,
  'My community is Garwali',
  'I belong to the exempted category: Yes',
  'My registration and NCO no. issued by the labour department, Govt. of W.B. is NCO/123',
  ...V2_FILES,
];
/** The 13 boxes of wbp_si_2024 on version 2 (community not given). */
export const CHECKS_V2_13: (string | RegExp)[] = [
  ...V2_HEAD,
  'My departmental candidate is No',
  ...V2_ADDRESS,
  ...V2_FILES,
];

/**
 * R1-61: version 2 of the drive is published, a new account (P1 by default) is logged in and the
 * draft is started on version 2 (201). No section is saved.
 */
export async function startV2(
  page: Page,
  drives: Drives,
  apply: Apply,
  who: CandValues = P1,
  code: string = DBW,
): Promise<AccountInput> {
  await drives.publishV2(code);
  const input = await drives.cand(page, who);
  expect((await apply.draft(page, code)).status()).toBe(201);
  return input;
}

/**
 * D4: draftD3 + the photo and the signature checked through upload.apiUpload. With version 2 the
 * draft starts on version 2 of the drive and answers the new required fields (R1-61).
 */
export async function draftD4(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who: CandValues = P1,
  version: 1 | 2 = 1,
): Promise<AccountInput> {
  let input: AccountInput;
  if (version === 2) {
    input = await startV2(page, drives, apply, who);
    expect((await apply.save(page, 'personal', 1, V2_PERSONAL)).status()).toBe(200);
    expect((await apply.save(page, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
    expect((await apply.save(page, 'education', 3, EDUCATION)).status()).toBe(200);
  } else {
    input = await draftD3(page, drives, apply, who);
  }
  await bothFiles(page, upload, DBW);
  return input;
}

/** D4s: the 4 sections of wbp_si_2024 (post_option = the first option) and the 2 files. */
export async function draftD4s(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who: CandValues = P1,
  version: 1 | 2 = 1,
): Promise<AccountInput> {
  let input: AccountInput;
  if (version === 2) {
    input = await startV2(page, drives, apply, who, SI);
  } else {
    input = await drives.cand(page, who);
    expect((await apply.draft(page, SI)).status()).toBe(201);
  }
  const sections: [string, Record<string, unknown>][] = [
    ['personal', version === 2 ? V2_PERSONAL : {}],
    ['department', { departmental: false }],
    ['post', { post_option: 'UB', paper_language: 'BN' }],
    ['education', { class_x_year: 2011, hs_year: 2013, graduation_year: 2016 }],
  ];
  for (const [index, [section, values]] of sections.entries()) {
    const res = await apply.save(page, section, index + 1, values, SI);
    expect(res.status(), `${section}: ${await res.text()}`).toBe(200);
  }
  await bothFiles(page, upload, SI);
  return input;
}

function main(page: Page): Locator {
  return page.getByRole('main');
}

/** The checkboxes of the checklist. */
export function checkboxes(page: Page): Locator {
  return main(page).locator('#preview-checklist input[type="checkbox"]');
}

/** The button "Submit application" (the text of the language). */
export function submitButton(page: Page, name = 'Submit application'): Locator {
  return main(page).getByRole('button', { name, exact: true });
}

/** The pages of the preview and the confirmation of the accessibility and screenshot specs. */
export type PageName = 'PREVIEW' | 'ERRORS' | 'NOTICE' | 'CONF' | 'READONLY';
export const PAGES: readonly PageName[] = ['PREVIEW', 'ERRORS', 'NOTICE', 'CONF', 'READONLY'];

/** The route of the submit of a drive (S for wbp_cons_2024). */
function submitPath(code: string): string {
  return `/candidate/v1/drives/${code}/application/submit`;
}

/** Clicks "Submit application" (the text of the language) and gives the status of the answer of
 *  the submit of the drive (S by default; R1-69 adds `code`). */
export async function submitAndWait(
  page: Page,
  name = 'Submit application',
  code: string = DBW,
): Promise<number> {
  const path = submitPath(code);
  const answer = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === path && response.request().method() === 'POST',
  );
  await submitButton(page, name).click();
  return (await answer).status();
}

/** Opens the preview of W (or `/bn` + W; R1-69: of the drive `code`) and waits for the heading of
 *  the step. */
export async function openPreview(
  page: Page,
  lang: 'en' | 'bn' = 'en',
  code: string = DBW,
): Promise<void> {
  await page.goto(`${lang === 'bn' ? '/bn' : ''}/drives/${code}/apply?section=preview`);
  await expect(main(page).locator('#rb-apply-section-title')).toBeVisible();
  await expect(checkboxes(page).first()).toBeVisible();
}

/** Ticks each box of the checklist and the declaration and types the place. */
export async function fillPreview(page: Page, place = 'Kolkata'): Promise<void> {
  const boxes = checkboxes(page);
  await expect(boxes.first()).toBeVisible();
  for (const box of await boxes.all()) await box.check();
  await main(page).locator('#preview-declaration').check();
  await main(page).locator('#preview-place').fill(place);
}

/** D4, then the POST of the submit through page.request (200). */
export async function submitted(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
): Promise<AccountInput> {
  const input = await draftD4(page, drives, apply, upload);
  await submitByRequest(page);
  return input;
}

/** The POST of the submit of the draft of W (R1-69: of the drive `code`) through page.request
 *  (200), as another window does: the digest of the checklist values of its view (owner decision
 *  OQ6). */
export async function submitByRequest(page: Page, code: string = DBW): Promise<void> {
  const draft = await page.request.get(`/candidate/v1/drives/${code}/application`);
  const view = (await draft.json()) as DraftView;
  const res = await page.request.post(submitPath(code), {
    headers: { origin: ORIGIN },
    data: {
      version: view.version,
      checklist: view.checklist.map((item) => item.id),
      declaration: true,
      place: 'Kolkata',
      language: 'en',
      checklistDigest: checklistDigestOf(view),
    },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/**
 * The personal section of the profile through the profile API, as another tab does: the values
 * of the profile with the changes (TC-R1-16-36).
 */
export async function changePersonalByApi(
  page: Page,
  changes: Record<string, unknown>,
): Promise<void> {
  const read = await page.request.get('/candidate/v1/profile');
  expect(read.status(), await read.text()).toBe(200);
  const profile = (await read.json()) as {
    version: number;
    personal: {
      fatherName: string;
      motherName: string;
      gender: string;
      category: string;
      maritalStatus: string | null;
      husbandName: string | null;
      religion: string | null;
      religionOther: string | null;
      community: string | null;
    };
  };
  // The 9 keys of the body (R1-61): the legacy keys of the view are the same keys of the body.
  const { fatherName, motherName, gender, category } = profile.personal;
  const { maritalStatus, husbandName, religion, religionOther, community } = profile.personal;
  const res = await page.request.put('/candidate/v1/profile/personal', {
    headers: { origin: ORIGIN },
    data: {
      version: profile.version,
      fatherName,
      motherName,
      gender,
      category,
      maritalStatus,
      husbandName,
      religion,
      religionOther,
      community,
      // R1-142: only the category OBC has an OBC community.
      obcCommunity: (changes.category ?? category) === 'OBC' ? 'kurmi' : null,
      ...changes,
    },
  });
  expect(res.status(), await res.text()).toBe(200);
}

interface ProfileRead {
  version: number;
  education: Record<string, unknown>[];
}

/**
 * A section of the profile through the profile API, as another tab does: `build` gets the profile
 * as it is and gives the body (without the version).
 */
export async function putProfileSection(
  page: Page,
  section: 'address' | 'education',
  build: (profile: ProfileRead) => Record<string, unknown>,
): Promise<void> {
  const read = await page.request.get('/candidate/v1/profile');
  expect(read.status(), await read.text()).toBe(200);
  const profile = (await read.json()) as ProfileRead;
  const res = await page.request.put(`/candidate/v1/profile/${section}`, {
    headers: { origin: ORIGIN },
    data: { version: profile.version, ...build(profile) },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/**
 * FULL of the test-case file for the account of the page (a candidate of drives.cand): married,
 * husband's name, religion `other` / Sarna, community null; a communication address that is not
 * the permanent address (ADDR1, ADDR2); marks 78.25 on item 0 and grade A+ on item 1.
 */
export async function fullProfile(
  page: Page,
  changes: Record<string, unknown> = {},
): Promise<void> {
  await changePersonalByApi(page, {
    maritalStatus: 'married',
    husbandName: 'RAHUL DAS',
    religion: 'other',
    religionOther: 'Sarna',
    community: null,
    ...changes,
  });
  await putProfileSection(page, 'address', () => ({
    permanent: ADDR1,
    confirmPermanentStateCode: ADDR1.stateCode,
    communicationSameAsPermanent: false,
    communication: ADDR2,
  }));
  await putProfileSection(page, 'education', () => ({
    items: [
      { ...EDU1[0], marks: 78.25, grade: null },
      { ...EDU1[1], marks: null, grade: 'A+' },
    ],
  }));
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

function ignore(): void {
  // The errors of a closed connection.
}

/** A superuser client of a database of the server for the time of fn. */
export async function asAdmin<T>(
  database: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const url = new URL(setting('PRB_E2E_ADMIN_URL'));
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', ignore);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * The name of the account of the mobile number (a test change as the superuser, as a correction
 * of the support desk; TC-R1-16-36). The name is not a value of the profile API.
 */
export async function setAccountName(mobile: string, name: string): Promise<void> {
  await asAdmin('prb_central', async (c) => {
    await c.query('set session_replication_role = replica');
    const result = await c.query(
      'update public.candidate_account set name = $2 where mobile = $1',
      [mobile, name],
    );
    if (result.rowCount !== 1) throw new Error('setAccountName: no account');
  });
}

/** The application rows of the drive database, ordered by id. */
export function applicationRows(code: string = DBW): Promise<Row[]> {
  return asAdmin(`prb_drive_${code}`, async (c) => {
    const result = await c.query<Row>('select * from public.application order by id');
    return result.rows;
  });
}

/**
 * P1i: the profile of the account of the mobile number has no address (a test change as the
 * superuser with no trigger, as the resets do). The function of the result puts the address back.
 */
export async function removeAddress(mobile: string): Promise<() => Promise<void>> {
  const saved = await asAdmin('prb_central', async (c) => {
    await c.query('set session_replication_role = replica');
    const row = await c.query<{ row: unknown }>(
      'select to_jsonb(p) as row from public.candidate_profile p where account_id = (select id from public.candidate_account where mobile = $1)',
      [mobile],
    );
    const result = await c.query(
      'update public.candidate_profile set residence_state_code = null, perm_state_code = null, perm_line = null, perm_district_code = null, perm_district_name = null, perm_subdivision_code = null, perm_police_station_code = null, perm_police_station_name = null, perm_post_office = null, perm_pin_code = null, perm_railway_station = null, comm_same_as_perm = null, comm_state_code = null, comm_line = null, comm_district_code = null, comm_district_name = null, comm_subdivision_code = null, comm_police_station_code = null, comm_police_station_name = null, comm_post_office = null, comm_pin_code = null, comm_railway_station = null where account_id = (select id from public.candidate_account where mobile = $1)',
      [mobile],
    );
    if (result.rowCount !== 1) throw new Error('removeAddress: no profile');
    return row.rows[0]?.row;
  });
  return async () => {
    await asAdmin('prb_central', async (c) => {
      await c.query('set session_replication_role = replica');
      // The saved row gives each column of the address again.
      await c.query(
        'update public.candidate_profile p set (residence_state_code, perm_state_code, perm_line, perm_district_code, perm_district_name, perm_subdivision_code, perm_police_station_code, perm_police_station_name, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, comm_state_code, comm_line, comm_district_code, comm_district_name, comm_subdivision_code, comm_police_station_code, comm_police_station_name, comm_post_office, comm_pin_code, comm_railway_station) = (select s.residence_state_code, s.perm_state_code, s.perm_line, s.perm_district_code, s.perm_district_name, s.perm_subdivision_code, s.perm_police_station_code, s.perm_police_station_name, s.perm_post_office, s.perm_pin_code, s.perm_railway_station, s.comm_same_as_perm, s.comm_state_code, s.comm_line, s.comm_district_code, s.comm_district_name, s.comm_subdivision_code, s.comm_police_station_code, s.comm_police_station_name, s.comm_post_office, s.comm_pin_code, s.comm_railway_station from jsonb_populate_record(null::public.candidate_profile, $2::jsonb) s) where p.account_id = (select id from public.candidate_account where mobile = $1)',
        [mobile, JSON.stringify(saved)],
      );
    });
  };
}
