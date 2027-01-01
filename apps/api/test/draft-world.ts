// The world of the application draft tests of the candidate group (R1-14): the drive list world of
// R1-13 (D4 with the 4 drives of drives/). Before each test the world removes each
// application_draft row of each drive database (as the superuser with no trigger, a test reset),
// so each test starts with no draft, and it records the highest id of audit_event and
// audit_change of each drive database (the watermark of driveEvents and driveChanges). The drive
// connections of the API read CENTRAL_DATABASE_URL from process.env (planner decision P2): the
// world sets it to the prb_app URL of prb_central and restores the old value after the file.
// It also has the values of the conventions of the test-case file and the helpers of the draft
// routes. After each change of the clock, log in again.
import { ADMIN_LOGIN_DRIVE_MIGRATION, createDriveDatabase } from '@prb/db';
import type { TelemetryMemory } from '@prb/telemetry';
import { driveDb, withAdmin, withLogin, MIGRATOR } from '@prb/test-world';
import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeEach, expect } from 'vitest';
import type { DriveConnectionsHolder } from '../src/application/drive-connections.provider.js';
import { DRIVE_CONNECTIONS } from '../src/application/tokens.js';
import { RECHECK_DRIVES } from '../src/drive-publish/tokens.js';
import { HOLD_DRIVES } from '../src/hold/tokens.js';
import { IPA, ORIGIN, UA, type ApiApp, type Row } from './account-world.js';
import { cand, seedVersion, useDriveListWorld, type Cand } from './drive-list-world.js';
import { eduOf, type ProfileWorld } from './profile-world.js';

export {
  T1,
  T2,
  bare,
  cand,
  driveJson,
  expectNothingWritten,
  personal,
  seedVersion,
  setClock,
} from './drive-list-world.js';
export type { Cand } from './drive-list-world.js';

const CENTRAL = 'prb_central';

// The admin group and the candidate group are 2 processes with 2 logins (R1-117). The tests have 1
// process, and its CENTRAL_DATABASE_URL is the login of the candidate group. So each drive holder
// of an admin app reads its settings (at its get, with no wait before it) with the URL of the admin
// group in their place.
export function useAdminDriveLogin(app: INestApplication, adminGroupUrl: string): void {
  for (const token of [HOLD_DRIVES, RECHECK_DRIVES, DRIVE_CONNECTIONS]) {
    const holder = app.get<DriveConnectionsHolder>(token, { strict: false });
    const get = holder.get.bind(holder);
    holder.get = (driveCode) => {
      const saved = process.env.CENTRAL_DATABASE_URL;
      process.env.CENTRAL_DATABASE_URL = adminGroupUrl;
      try {
        return get(driveCode);
      } finally {
        if (saved === undefined) delete process.env.CENTRAL_DATABASE_URL;
        else process.env.CENTRAL_DATABASE_URL = saved;
      }
    };
  }
}

// The route of the draft of a drive (L5).
export function APP(code: string): string {
  return `/candidate/v1/drives/${code}/application`;
}

// The route of a section of the draft of a drive.
export function SECTION(code: string, section: string): string {
  return `${APP(code)}/sections/${section}`;
}

// The accounts of the test-case file (the values of CAND).
export type CandValues = Parameters<typeof cand>[2];
export const P1: CandValues = { dob: '1995-06-15', gender: 'male', category: 'UR', state: 'IN-WB' };
export const P2: CandValues = {
  dob: '1995-06-15',
  gender: 'male',
  category: 'OBC',
  state: 'IN-AS',
};
export const P3: CandValues = {
  dob: '1998-06-15',
  gender: 'female',
  category: 'UR',
  state: 'IN-WB',
};
export const P4: CandValues = { dob: '1998-06-15', gender: 'male', category: 'UR', state: 'IN-WB' };
export const P5: CandValues = { dob: '1990-06-15', gender: 'male', category: 'UR', state: 'IN-WB' };
export const P6: CandValues = {
  dob: '1991-01-01',
  gender: 'transgender',
  category: 'UR',
  state: 'IN-WB',
};
export const P7: CandValues = {
  dob: '1995-06-15',
  gender: 'male',
  category: 'OBC',
  state: 'IN-WB',
};
export const P8: CandValues = {
  dob: '1995-06-15',
  gender: 'male',
  category: 'EWS',
  state: 'IN-WB',
};
export const P9: CandValues = { dob: '1995-06-15', gender: 'male', category: 'UR', state: 'IN-AS' };

// The profile values of P1 in the draft of wbp_cons_2024 at the start (TC-R1-14-01). R1-152: the
// other 2 years show only for hs_passed Yes.
export const P1_FORM = {
  birth_date: '1995-06-15',
  gender: 'M',
  category: 'G',
  domicile_state: '36',
  ews: false,
  class_x_year: 2011,
};
export const YEAR_KEYS = ['class_x_year', 'hs_year', 'graduation_year'];
export const PROFILE_KEYS = [
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'ews',
  ...YEAR_KEYS,
];

// The bodies of the test-case file for wbp_cons_2024.
export const SVC_N = { service_group: 'N', nco: false, msp: false };
export function SVC_H(y: unknown, m: unknown, d: unknown): Record<string, unknown> {
  return {
    service_group: 'H',
    service_years: y,
    service_months: m,
    service_days: d,
    nco: false,
    msp: false,
  };
}
// R1-152: the years come from the profile (EDU3), so the body of the section has only hs_passed.
// EDU_W: the values of the section in the draft.
export const EDU_B = { hs_passed: true };
export const EDU_W = { class_x_year: 2011, hs_passed: true, hs_year: 2013, graduation_year: 2016 };
// The years of Madhyamik, Higher Secondary and graduation. null: the profile has no such level.
export type Years = [number | null, number | null, number | null];
// Saves the education section of the profile with the years.
export async function setYears(w: ProfileWorld, cookie: string, years: Years): Promise<void> {
  const profile = await w.getProfile(cookie);
  const { version } = profile.body as { version: number };
  const res = await w.put('education', cookie, { version, items: eduOf(...years) });
  expect(res.status, res.text).toBe(200);
}
// The service of TC-R1-14-37 and TC-R1-14-44: group E with 0 years, 0 months and 0 days.
export const SVC_E = { ...SVC_H(0, 0, 0), service_group: 'E' };

export interface CallOptions {
  cookie?: string;
  body?: unknown;
  // Each request has X-Forwarded-For IPA, User-Agent prb-test/1.0 and the Origin of the portal;
  // a header here replaces the default. origin null sends no Origin.
  headers?: Record<string, string>;
  origin?: string | null;
  // A raw body text with the type application/json (a body that is not JSON, a padded body).
  raw?: string;
}

// A request to an app with the headers of the world. PATCH too (ApiApp.send has no PATCH).
export function call(
  c: ApiApp,
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  options: CallOptions = {},
): Promise<request.Response> {
  let req = request(c.server)[method](path).set('X-Forwarded-For', IPA).set('User-Agent', UA);
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) req = req.set('Origin', origin);
  if (options.cookie !== undefined) req = req.set('Cookie', options.cookie);
  for (const [name, value] of Object.entries(options.headers ?? {})) req = req.set(name, value);
  if (options.raw !== undefined) {
    return req.set('Content-Type', 'application/json').send(options.raw);
  }
  return options.body === undefined ? req : req.send(options.body as object);
}

// POST APP(code) with the body {}.
export function start(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  headers?: Record<string, string>,
): Promise<request.Response> {
  return call(c, 'post', APP(code), {
    ...(cookie === undefined ? {} : { cookie }),
    body: {},
    ...(headers === undefined ? {} : { headers }),
  });
}

// GET APP(code).
export function readDraft(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
): Promise<request.Response> {
  return call(c, 'get', APP(code), cookie === undefined ? {} : { cookie });
}

// PUT SECTION(code, section) with { version, values }.
export function saveSection(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  section: string,
  version: unknown,
  values: unknown,
  headers?: Record<string, string>,
): Promise<request.Response> {
  return call(c, 'put', SECTION(code, section), {
    ...(cookie === undefined ? {} : { cookie }),
    body: { version, values },
    ...(headers === undefined ? {} : { headers }),
  });
}

// The application_draft row of an account in the drive database, as prb_migrator.
export async function draftRow(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<Row | undefined> {
  return withLogin(w.pg, MIGRATOR, driveDb(code), async (c) => {
    const result = await c.query<Row>('select * from application_draft where candidate_id = $1', [
      accountId,
    ]);
    return result.rows[0];
  });
}

// The rows of a table of a drive database, as the superuser (only the fixed tables of the tests).
export async function driveRows(
  w: ProfileWorld,
  code: string,
  table: 'application_draft' | 'application' | 'summary_outbox',
): Promise<Row[]> {
  return withAdmin(w.pg, driveDb(code), async (c) => {
    switch (table) {
      case 'application_draft':
        return (await c.query<Row>('select * from public.application_draft order by id')).rows;
      case 'application':
        return (await c.query<Row>('select * from public.application order by id')).rows;
      case 'summary_outbox':
        return (await c.query<Row>('select * from public.summary_outbox order by id')).rows;
    }
  });
}

// The names of the drive databases of the server.
export async function driveDatabases(
  w: ProfileWorld | { pg: ProfileWorld['pg'] },
): Promise<string[]> {
  return withAdmin(w.pg, 'postgres', async (c) => {
    const result = await c.query<{ datname: string }>(
      "select datname from pg_database where datname like 'prb\\_drive\\_%' order by datname",
    );
    return result.rows.map((row) => row.datname);
  });
}

interface Watermark {
  event: string;
  change: string;
}

// The watermark of each drive database of the running test.
const watermarks = new Map<string, Watermark>();

async function watermarkOf(client: pg.Client): Promise<Watermark> {
  const result = await client.query<Watermark>(
    'select (select coalesce(max(id), 0) from audit_event)::text as event, (select coalesce(max(id), 0) from audit_change)::text as change',
  );
  const row = result.rows[0];
  if (row === undefined) throw new Error('no watermark');
  return row;
}

// The audit_event rows of a drive database after the watermark of the test, ordered by id.
export async function driveEvents(w: ProfileWorld, code: string, action?: string): Promise<Row[]> {
  const database = driveDb(code);
  const mark = watermarks.get(database)?.event ?? '0';
  return withAdmin(w.pg, database, async (c) => {
    const result =
      action === undefined
        ? await c.query<Row>('select * from audit_event where id > $1::bigint order by id', [mark])
        : await c.query<Row>(
            'select * from audit_event where id > $1::bigint and action = $2 order by id',
            [mark, action],
          );
    return result.rows;
  });
}

// The audit_change rows of a drive database after the watermark of the test, ordered by id.
export async function driveChanges(w: ProfileWorld, code: string, table?: string): Promise<Row[]> {
  const database = driveDb(code);
  const mark = watermarks.get(database)?.change ?? '0';
  return withAdmin(w.pg, database, async (c) => {
    const result =
      table === undefined
        ? await c.query<Row>('select * from audit_change where id > $1::bigint order by id', [mark])
        : await c.query<Row>(
            'select * from audit_change where id > $1::bigint and table_name = $2 order by id',
            [mark, table],
          );
    return result.rows;
  });
}

type JsonObject = Record<string, unknown>;

interface FormJson {
  sections: JsonObject[];
  fields: JsonObject[];
}

function formOf(config: JsonObject): FormJson {
  return (config.rules as JsonObject).form as FormJson;
}

// t_text_2024 of the test-case file: a 4th section `other` with 2 text fields.
export function textEdit(config: JsonObject): void {
  const form = formOf(config);
  form.sections.push({ id: 'other', title: { en: 'Other details', bn: 'অন্যান্য তথ্য' } });
  form.fields.push(
    {
      id: 'identification_mark',
      section: 'other',
      type: 'text',
      maxLength: 100,
      required: true,
      label: { en: 'Identification mark', bn: 'সনাক্তকরণ চিহ্ন' },
    },
    {
      id: 'name_in_bengali',
      section: 'other',
      type: 'text',
      maxLength: 50,
      format: 'name_bn',
      required: false,
      label: { en: 'Name in Bengali', bn: 'বাংলায় নাম' },
    },
  );
}

// t_big_2024 (R1-14 review): 5 more sections `big1`..`big5`, each with 2 optional text fields of
// at most 2000 characters. 5 full sections are more than the size limit of a draft (64 KiB).
export const BIG_SECTIONS = ['big1', 'big2', 'big3', 'big4', 'big5'] as const;
export function bigEdit(config: JsonObject): void {
  const form = formOf(config);
  for (const id of BIG_SECTIONS) {
    form.sections.push({ id, title: { en: `Notes ${id}`, bn: `টীকা ${id}` } });
    for (const part of ['a', 'b']) {
      form.fields.push({
        id: `${id}_${part}`,
        section: id,
        type: 'text',
        maxLength: 2000,
        required: false,
        label: { en: `Note ${id} ${part}`, bn: `টীকা ${id} ${part}` },
      });
    }
  }
}

// Takes the code out of the values of each condition on the field.
function dropValue(node: unknown, field: string, code: string): void {
  if (Array.isArray(node)) {
    for (const part of node) dropValue(part, field, code);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const entry = node as { field?: unknown; values?: unknown };
  if (entry.field === field && Array.isArray(entry.values)) {
    entry.values = (entry.values as unknown[]).filter((value) => value !== code);
  }
  for (const value of Object.values(node)) dropValue(value, field, code);
}

// t_obc_split_2024 of the test-case file: no option O, the band abo_mf for A only (18 to 33) and
// a new band b_mf for B (18 to 31) after it.
export function obcSplitEdit(config: JsonObject): void {
  const rules = config.rules as JsonObject;
  const category = formOf(config).fields.find((field) => field.id === 'category') as {
    options: { code: string }[];
  };
  category.options = category.options.filter((option) => option.code !== 'O');
  dropValue([rules.eligibility, rules.age, rules.fee, rules.documents], 'category', 'O');
  const bands = (rules.age as { bands: { id: string }[] }).bands;
  const index = bands.findIndex((band) => band.id === 'abo_mf');
  const mf = { op: 'in', field: 'gender', values: ['M', 'F'] };
  bands[index] = {
    id: 'abo_mf',
    when: { op: 'all', of: [{ op: 'in', field: 'category', values: ['A'] }, mf] },
    minYears: 18,
    maxYears: 33,
  } as { id: string };
  bands.splice(index + 1, 0, {
    id: 'b_mf',
    when: { op: 'all', of: [{ op: 'in', field: 'category', values: ['B'] }, mf] },
    minYears: 18,
    maxYears: 31,
  } as { id: string });
}

// A synthetic drive of the test-case file with a real drive database (planner decision P17): the
// database is made 1 time for each test file with createDriveDatabase; the registry row (which
// the drive list world removes before each test) and the version row are put in again for each
// test, with the content of wbp_cons_2024 v1 changed by edit.
export async function testDrive(
  w: ProfileWorld,
  code: string,
  edit?: (config: JsonObject) => void,
): Promise<void> {
  const known = (await driveDatabases(w)).includes(driveDb(code));
  if (known) {
    await w.pg.guardOff(CENTRAL, async (c) => {
      await c.query(
        // The database has all drive files: the row has a schema version (R1-117).
        "insert into public.drive_database (drive_code, host, port, database_name, state, schema_version) values ($1, $2, $3, $4, 'ready', $5) on conflict (drive_code) do nothing",
        [code, w.pg.host, w.pg.port, driveDb(code), ADMIN_LOGIN_DRIVE_MIGRATION],
      );
    });
  } else {
    await createDriveDatabase({ code }, { url: w.pg.migratorUrl });
  }
  await seedVersion(w, { code, version: 1, ...(edit === undefined ? {} : { edit }) });
}

// The body of an answer as an object.
export function bodyOf(res: request.Response): Record<string, unknown> {
  return res.body as Record<string, unknown>;
}

// The state of each section of a view, in order.
export function statesOf(res: request.Response): string[] {
  return (bodyOf(res).sections as { state: string }[]).map((section) => section.state);
}

// A draft_invalid answer: 422, and the items { path, fieldId, code, params } in order.
export function expectInvalid(
  res: request.Response,
  items: { fieldId: string; code: string; params?: Record<string, unknown>; path?: string }[],
): void {
  expect(res.status, res.text).toBe(422);
  expect(res.body).toStrictEqual({
    error: 'draft_invalid',
    fields: items.map((item) => ({
      path: item.path ?? `values.${item.fieldId}`,
      fieldId: item.fieldId,
      code: item.code,
      params: item.params ?? {},
    })),
    requestId: res.headers['x-request-id'],
  });
}

// A new account with a complete profile and its draft in a drive (201).
export async function withDraft(
  w: ProfileWorld,
  c: ApiApp,
  values: CandValues,
  code = 'wbp_cons_2024',
): Promise<Cand> {
  const made = await cand(w, c, values);
  const res = await start(c, made.cookie, code);
  expect(res.status, res.text).toBe(201);
  return made;
}

// The draft of TC-R1-14-10 in wbp_cons_2024: personal saved with {}, service with SVC-N and
// education with EDU_B (version 4). The answer of the last PUT.
export async function fullDraft(c: ApiApp, cookie: string): Promise<request.Response> {
  const steps: [string, Record<string, unknown>][] = [
    ['personal', {}],
    ['service', SVC_N],
    ['education', EDU_B],
  ];
  let last: request.Response | undefined;
  for (const [index, [section, values]] of steps.entries()) {
    last = await saveSection(c, cookie, 'wbp_cons_2024', section, index + 1, values);
    expect(last.status, `${section} ${last.text}`).toBe(200);
  }
  if (last === undefined) throw new Error('no save');
  return last;
}

// The draft of an account in a drive, with the current version: each save sends it, and a 200
// takes the new version of the answer.
export interface DraftSaver {
  version: number;
  start(): Promise<request.Response>;
  read(): Promise<request.Response>;
  save(section: string, values: unknown): Promise<request.Response>;
}

export function saverOf(c: ApiApp, cookie: string, code: string): DraftSaver {
  const saver: DraftSaver = {
    version: 1,
    start: () => start(c, cookie, code),
    read: () => readDraft(c, cookie, code),
    async save(section, values) {
      const res = await saveSection(c, cookie, code, section, saver.version, values);
      if (res.status === 200) saver.version = (res.body as { version: number }).version;
      return res;
    },
  };
  return saver;
}

// Registers the hooks of the test file (see useDriveListWorld). Before each test: no draft, no
// application and no outbox row in a drive database, application_no_seq at 1, and the watermark of the audit tables of each drive database.
// telemetry (R1-15): the memory of the spans of the apps (see useAccountWorld).
export function useDraftWorld(
  options: { telemetry?: { memory: TelemetryMemory }; queueRedis?: 'own' | 'same' } = {},
): () => ProfileWorld {
  const saved = process.env.CENTRAL_DATABASE_URL;
  let pgWorld: ProfileWorld['pg'] | undefined;
  const world = useDriveListWorld({
    ...options,
    beforeTest(pg) {
      pgWorld = pg;
      process.env.CENTRAL_DATABASE_URL = pg.appUrl;
      return Promise.resolve();
    },
  });

  beforeEach(async () => {
    if (pgWorld === undefined) throw new Error('the draft world did not start');
    const pg = pgWorld;
    watermarks.clear();
    for (const database of await driveDatabases({ pg })) {
      await pg.guardOff(database, async (c) => {
        await c.query('delete from public.application_draft');
        await c.query('delete from public.application_draft_pdf');
        // R1-16 (planner decision P18): no application and no outbox row; numbers start at 1.
        await c.query('delete from public.summary_outbox');
        // R1-17 and R1-68: the documents, the messages and the hold rows of an application go
        // first (foreign keys).
        await c.query('delete from public.application_document');
        await c.query('delete from public.application_hold');
        await c.query('delete from public.application_message');
        // R1-22: the edit rows of an application go before it (foreign key).
        await c.query('delete from public.application_edit');
        await c.query('delete from public.application');
        await c.query('alter sequence public.application_no_seq restart with 1');
        watermarks.set(database, await watermarkOf(c));
      });
    }
  });

  afterAll(() => {
    if (saved === undefined) delete process.env.CENTRAL_DATABASE_URL;
    else process.env.CENTRAL_DATABASE_URL = saved;
  });

  return world;
}
