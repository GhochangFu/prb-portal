// The world of the final submit tests of the candidate group (R1-16): the files world of R1-15
// (1 S3 store for each test file). Before each test it also removes each candidate_summary row of
// prb_central (as the superuser with no trigger, a test reset); the draft world removes each
// application and summary_outbox row of each drive database and restarts application_no_seq
// (planner decision P18). It has the values of the test-case file (B0, LAST, AFTER) and the
// helpers of the submit route. After each change of the clock, log in again.
import { checklistDigestOf, type DraftView } from '@prb/application';
import { F1, J } from '@prb/files/test-support';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { beforeEach, expect } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import { APP, EDU_W, SVC_H, call, type CallOptions, type CandValues } from './draft-world.js';
import { P1, cand, readDraft, saveSection, start, up, useFilesWorld } from './files-world.js';
import { DECL } from './declaration-world.js';
import type { Cand } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';

export {
  P1,
  P4,
  P7,
  T1,
  cand,
  driveChanges,
  driveEvents,
  draftRow,
  readDraft,
  saveSection,
  setClock,
  start,
  up,
} from './files-world.js';
export {
  APP,
  EDU_W,
  SECTION,
  SVC_H,
  call,
  driveRows,
  seedVersion,
  type CallOptions,
} from './draft-world.js';
export type { Cand } from './drive-list-world.js';

const CENTRAL = 'prb_central';

// The last moment of the window of wbp_cons_2024 v1 and the first moment after it.
export const LAST = '2024-04-05T18:29:59.999Z';
export const AFTER = '2024-04-05T18:30:00.000Z';

// The checklist of B0: the 7 boxes of wbp_cons_2024 (no field post_option).
export const CHECKLIST = [
  'name',
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'photo',
  'signature',
];

// The signature of the drives of drives/ (350 x 90, 10 KiB).
export const SIGNATURE = J(350, 90, 10240);

// The route of the final submit of a drive.
export function SUBMIT(code: string): string {
  return `${APP(code)}/submit`;
}

/** B0 of the test-case file with the version. */
export function B0(version: number): Record<string, unknown> {
  return { version, checklist: [...CHECKLIST], declaration: true, place: 'Kolkata' };
}

/** A digest of the checklist values that no view has (the form of the key only). */
export const NO_DIGEST = '0'.repeat(64);

/**
 * The digest of the checklist values of the current view of the draft (owner decision OQ6), as
 * the preview sends it; NO_DIGEST when the GET gives no view (no draft, an unknown drive).
 */
export async function digestOf(c: ApiApp, cookie: string, code: string): Promise<string> {
  const res = await readDraft(c, cookie, code);
  return res.status === 200 ? checklistDigestOf(res.body as DraftView) : NO_DIGEST;
}

/**
 * POST SUBMIT(code). A plain object body with no own key checklistDigest gets the digest of the
 * current view first (digestOf), as the preview sends it; a body with the key keeps its value.
 */
export async function submit(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  body: unknown,
  options: CallOptions = {},
): Promise<request.Response> {
  const sent =
    cookie !== undefined &&
    typeof body === 'object' &&
    body !== null &&
    !Array.isArray(body) &&
    !Object.hasOwn(body, 'checklistDigest')
      ? { ...body, checklistDigest: await digestOf(c, cookie, code) }
      : body;
  return call(c, 'post', SUBMIT(code), {
    ...(cookie === undefined ? {} : { cookie }),
    body: sent,
    ...options,
  });
}

// The version of the draft of an account (GET of the draft).
export async function versionOf(c: ApiApp, cookie: string, code: string): Promise<number> {
  const res = await readDraft(c, cookie, code);
  expect(res.status, res.text).toBe(200);
  return (res.body as { version: number }).version;
}

// The name of an account in prb_central (a test change as the superuser).
export async function setAccountName(
  w: ProfileWorld,
  accountId: string,
  name: string,
): Promise<void> {
  await w.pg.guardOff(CENTRAL, async (c) => {
    await c.query('update public.candidate_account set name = $2 where id = $1', [accountId, name]);
  });
}

// The sections of a draft, saved 1 after the other with the version of each answer, then the
// files checked (by default the photo and the signature), then the upload declarations of R1-60
// ticked through their route (by default both, at text version 1, in English). The account and
// the version of the draft.
export async function fillDraft(
  c: ApiApp,
  made: Cand,
  code: string,
  sections: [string, Record<string, unknown>][],
  files: readonly (readonly [string, Uint8Array])[] = [
    ['photo', F1],
    ['signature', SIGNATURE],
  ],
  declarations: readonly ('photo' | 'signature')[] = ['photo', 'signature'],
): Promise<Cand & { version: number }> {
  const res = await start(c, made.cookie, code);
  expect(res.status, res.text).toBe(201);
  let version = 1;
  for (const [section, values] of sections) {
    const saved = await saveSection(c, made.cookie, code, section, version, values);
    expect(saved.status, `${section} ${saved.text}`).toBe(200);
    version = (saved.body as { version: number }).version;
  }
  for (const [slot, file] of files) {
    const done = await up(c, made.cookie, code, slot, file);
    expect(done.status, `${slot} ${done.text}`).toBe(200);
    version = (done.body as { version: number }).version;
  }
  for (const id of declarations) {
    const ticked = await DECL(c, made.cookie, code, id, {
      version,
      textVersion: 1,
      lang: 'en',
      ticked: true,
    });
    expect(ticked.status, `${id} ${ticked.text}`).toBe(200);
    version = (ticked.body as { version: number }).version;
  }
  return { ...made, version };
}

// The 3 sections of D4 in wbp_cons_2024.
export const D4_SECTIONS: [string, Record<string, unknown>][] = [
  ['personal', {}],
  ['service', SVC_H(3, 0, 0)],
  ['education', EDU_W],
];

/** D4: a new account (P1 by default) with the 3 sections saved (service SVC_H(3, 0, 0), education
 *  EDU_W) and the photo and the signature checked. The account and the draft version. */
export async function draftD4(
  w: ProfileWorld,
  c: ApiApp,
  values: CandValues = P1,
  name?: string,
  declarations?: readonly ('photo' | 'signature')[],
): Promise<Cand & { version: number }> {
  const made = await cand(w, c, values);
  if (name !== undefined) await setAccountName(w, made.id, name);
  return fillDraft(c, made, 'wbp_cons_2024', D4_SECTIONS, undefined, declarations);
}

/** D4s: the same for wbp_si_2024 (P1 is eligible: 28 years on 2024-01-01, band g_mf 20 to 30). */
export async function draftD4s(
  w: ProfileWorld,
  c: ApiApp,
  values: CandValues = P1,
): Promise<Cand & { version: number }> {
  const made = await cand(w, c, values);
  return fillDraft(c, made, 'wbp_si_2024', [
    ['personal', {}],
    ['department', { departmental: false }],
    ['post', { post_option: 'UB', paper_language: 'BN' }],
    ['education', { class_x_year: 2011, hs_year: 2013, graduation_year: 2016 }],
  ]);
}

/** The counts of application, summary_outbox, audit_event, audit_change and the draft version. */
export function countsOf(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<Record<string, number>> {
  return withAdmin(w.pg, driveDb(code), async (c) => {
    const result = await c.query<Record<string, number>>(
      'select (select count(*) from public.application)::int as application, (select count(*) from public.summary_outbox)::int as outbox, (select count(*) from public.audit_event)::int as events, (select count(*) from public.audit_change)::int as changes, (select coalesce(max(version), 0) from public.application_draft where candidate_id = $1)::int as version',
      [accountId],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no counts');
    return row;
  });
}

/** last_value and is_called of application_no_seq. */
export function sequenceOf(
  w: ProfileWorld,
  code: string,
): Promise<{ last: number; called: boolean }> {
  return withAdmin(w.pg, driveDb(code), async (c) => {
    const result = await c.query<{ last: number; called: boolean }>(
      'select last_value::int as last, is_called as called from public.application_no_seq',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no sequence');
    return row;
  });
}

/** The application row of an account (dob as text), as the superuser. */
export async function applicationOf(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<Row | undefined> {
  return withAdmin(w.pg, driveDb(code), async (c) => {
    const result = await c.query<Row>(
      'select *, dob::text as dob, fee::text as fee from public.application where candidate_id = $1',
      [accountId],
    );
    return result.rows[0];
  });
}

/** Moves the draft of an account to a version of the drive, as the corrigendum re-check of R1-54
 *  will do (a test change as the superuser; owner decision OQ3 (b)). */
export async function moveDraft(
  w: ProfileWorld,
  code: string,
  accountId: string,
  version: number,
): Promise<void> {
  await w.pg.guardOff(driveDb(code), async (c) => {
    const result = await c.query(
      'update public.application_draft set config_version = $2, rules_version = $3 where candidate_id = $1',
      [accountId, version, `${code}.v${String(version)}`],
    );
    if (result.rowCount !== 1) throw new Error('no draft');
  });
}

/**
 * A barrier on the draft row of an account: a superuser transaction holds `select ... for update`
 * on the row until the function of the result runs (then it commits). A request that locks or
 * updates the row waits for it.
 */
export async function holdDraft(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<() => Promise<void>> {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready = (): void => undefined;
  const locked = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const done = withAdmin(w.pg, driveDb(code), async (c) => {
    await c.query('begin');
    await c.query('select 1 from public.application_draft where candidate_id = $1 for update', [
      accountId,
    ]);
    ready();
    await held;
    await c.query('commit');
  });
  await Promise.race([locked, done]);
  return async () => {
    release();
    await done;
  };
}

/**
 * R1-22: a test transaction holds the lock of the application row of the account (select ... for
 * update) until the function of the result runs (then it commits), as holdDraft for the draft. A
 * request that locks or updates the row waits for it.
 */
export async function holdApplication(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<() => Promise<void>> {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready = (): void => undefined;
  const locked = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const done = withAdmin(w.pg, driveDb(code), async (c) => {
    await c.query('begin');
    await c.query('select 1 from public.application where candidate_id = $1 for update', [
      accountId,
    ]);
    ready();
    await held;
    await c.query('commit');
  });
  await Promise.race([locked, done]);
  return async () => {
    release();
    await done;
  };
}

/** Waits until n sessions of the drive database wait for a lock, or until `settled` settles
 *  (a request that did not wait). Fails after 15 s. */
export async function untilLockWaiters(
  w: ProfileWorld,
  code: string,
  n: number,
  settled?: Promise<unknown>,
): Promise<void> {
  const state = { over: false };
  const end = (): void => {
    state.over = true;
  };
  void settled?.then(end, end);
  const limit = Date.now() + 15_000;
  while (Date.now() < limit) {
    if (state.over) return;
    const waiting = await withAdmin(w.pg, driveDb(code), async (c) => {
      const result = await c.query<{ n: number }>(
        "select count(*)::int as n from pg_catalog.pg_stat_activity where datname = $1 and wait_event_type = 'Lock'",
        [driveDb(code)],
      );
      return result.rows[0]?.n ?? 0;
    });
    if (waiting >= n) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('no lock waiter');
}

/** P1i: the profile of the account has no address (a test change as the superuser). The function
 *  of the result puts the address back. */
export async function removeAddress(
  w: ProfileWorld,
  accountId: string,
): Promise<() => Promise<void>> {
  const saved = await w.pg.guardOff(CENTRAL, async (c) => {
    const result = await c.query<Row>(
      'select to_jsonb(p) as row from public.candidate_profile p where account_id = $1',
      [accountId],
    );
    await c.query(
      'update public.candidate_profile set residence_state_code = null, perm_state_code = null, perm_line = null, perm_district_code = null, perm_district_name = null, perm_subdivision_code = null, perm_police_station_code = null, perm_police_station_name = null, perm_post_office = null, perm_pin_code = null, perm_railway_station = null, comm_same_as_perm = null, comm_state_code = null, comm_line = null, comm_district_code = null, comm_district_name = null, comm_subdivision_code = null, comm_police_station_code = null, comm_police_station_name = null, comm_post_office = null, comm_pin_code = null, comm_railway_station = null where account_id = $1',
      [accountId],
    );
    return result.rows[0]?.row;
  });
  if (saved === undefined) throw new Error('no profile');
  return async () => {
    await w.pg.guardOff(CENTRAL, async (c) => {
      // The saved row gives each column of the address again.
      await c.query(
        'update public.candidate_profile p set (residence_state_code, perm_state_code, perm_line, perm_district_code, perm_district_name, perm_subdivision_code, perm_police_station_code, perm_police_station_name, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, comm_state_code, comm_line, comm_district_code, comm_district_name, comm_subdivision_code, comm_police_station_code, comm_police_station_name, comm_post_office, comm_pin_code, comm_railway_station) = (select s.residence_state_code, s.perm_state_code, s.perm_line, s.perm_district_code, s.perm_district_name, s.perm_subdivision_code, s.perm_police_station_code, s.perm_police_station_name, s.perm_post_office, s.perm_pin_code, s.perm_railway_station, s.comm_same_as_perm, s.comm_state_code, s.comm_line, s.comm_district_code, s.comm_district_name, s.comm_subdivision_code, s.comm_police_station_code, s.comm_police_station_name, s.comm_post_office, s.comm_pin_code, s.comm_railway_station from jsonb_populate_record(null::public.candidate_profile, $2::jsonb) s) where p.account_id = $1',
        [accountId, JSON.stringify(saved)],
      );
    });
  };
}

/** A change of the personal section of the profile through the profile route. */
export async function changePersonal(
  w: ProfileWorld,
  cookie: string,
  values: Record<string, unknown>,
): Promise<void> {
  const profile = await w.getProfile(cookie);
  expect(profile.status, profile.text).toBe(200);
  const body = profile.body as {
    version: number;
    personal: { fatherName: string; motherName: string; gender: string; category: string };
  };
  const { fatherName, motherName } = body.personal;
  const res = await w.put('personal', cookie, {
    version: body.version,
    fatherName,
    motherName,
    gender: 'male',
    category: 'UR',
    maritalStatus: 'unmarried',
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
    obcCommunity: values.category === 'OBC' ? 'kurmi' : null,
    ...values,
  });
  expect(res.status, res.text).toBe(200);
}

// Registers the hooks of the test file (see useFilesWorld). Before each test: no candidate_summary
// row in prb_central.
export function useSubmitWorld(): () => ProfileWorld {
  const world = useFilesWorld();
  beforeEach(async () => {
    await world().pg.guardOff(CENTRAL, async (c) => {
      await c.query('delete from public.candidate_summary');
    });
  });
  return world;
}

/** TC-R1-16-39: runs fn while a trigger of the drive database (made as the superuser) refuses
 *  each audit event application.submitted. The trigger and its function go after fn. */
export async function withFailingAudit<T>(
  w: ProfileWorld,
  code: string,
  fn: () => Promise<T>,
): Promise<T> {
  await withAdmin(w.pg, driveDb(code), async (client) => {
    await client.query(
      "create function public.t_r1_16_fail() returns trigger language plpgsql as $$ begin raise exception 'test'; end $$",
    );
    await client.query(
      "create trigger t_r1_16_fail before insert on public.audit_event for each row when (new.action = 'application.submitted') execute function public.t_r1_16_fail()",
    );
  });
  try {
    return await fn();
  } finally {
    await withAdmin(w.pg, driveDb(code), async (client) => {
      await client.query('drop trigger if exists t_r1_16_fail on public.audit_event');
      await client.query('drop function if exists public.t_r1_16_fail()');
    });
  }
}
