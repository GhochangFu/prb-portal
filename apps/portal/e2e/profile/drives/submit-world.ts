// The shared values and helpers of the preview and final submit tests in the browser (R1-16): the
// draft D4 (D3, the 2 files checked and the 2 upload declarations ticked), the draft D4s of
// wbp_si_2024, the fill of the preview, the submit through page.request, the application rows of a
// drive database, and the removal of the address of a profile (P1i). The test data is synthetic.
import { checklistDigestOf, type DraftView } from '@prb/application/form';
import { J } from '@prb/files/test-support';
import type { Locator, Page } from '@playwright/test';
import pg from 'pg';
import { readState } from '../state';
import { ORIGIN, type AccountInput, type Row } from '../world';
import type { Apply } from './apply-world';
import type { CandValues, Drives } from './drives-world';
import { W, draftD3 } from './layout-world';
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

/** D4: draftD3 + the photo and the signature checked through upload.apiUpload. */
export async function draftD4(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who: CandValues = P1,
): Promise<AccountInput> {
  const input = await draftD3(page, drives, apply, who);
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
): Promise<AccountInput> {
  const input = await drives.cand(page, who);
  expect((await apply.draft(page, SI)).status()).toBe(201);
  const sections: [string, Record<string, unknown>][] = [
    ['personal', {}],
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
      ...changes,
    },
  });
  expect(res.status(), await res.text()).toBe(200);
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

function ignore(): void {
  // The errors of a closed connection.
}

// A superuser client of a database of the server for the time of fn.
async function asAdmin<T>(database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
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
      'update public.candidate_profile set perm_state_code = null, perm_line = null, perm_district_code = null, perm_district_name = null, perm_subdivision_code = null, perm_police_station_code = null, perm_police_station_name = null, perm_post_office = null, perm_pin_code = null, perm_railway_station = null, comm_same_as_perm = null, comm_state_code = null, comm_line = null, comm_district_code = null, comm_district_name = null, comm_subdivision_code = null, comm_police_station_code = null, comm_police_station_name = null, comm_post_office = null, comm_pin_code = null, comm_railway_station = null where account_id = (select id from public.candidate_account where mobile = $1)',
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
        'update public.candidate_profile p set (perm_state_code, perm_line, perm_district_code, perm_district_name, perm_subdivision_code, perm_police_station_code, perm_police_station_name, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, comm_state_code, comm_line, comm_district_code, comm_district_name, comm_subdivision_code, comm_police_station_code, comm_police_station_name, comm_post_office, comm_pin_code, comm_railway_station) = (select s.perm_state_code, s.perm_line, s.perm_district_code, s.perm_district_name, s.perm_subdivision_code, s.perm_police_station_code, s.perm_police_station_name, s.perm_post_office, s.perm_pin_code, s.perm_railway_station, s.comm_same_as_perm, s.comm_state_code, s.comm_line, s.comm_district_code, s.comm_district_name, s.comm_subdivision_code, s.comm_police_station_code, s.comm_police_station_name, s.comm_post_office, s.comm_pin_code, s.comm_railway_station from jsonb_populate_record(null::public.candidate_profile, $2::jsonb) s) where p.account_id = (select id from public.candidate_account where mobile = $1)',
        [mobile, JSON.stringify(saved)],
      );
    });
  };
}
