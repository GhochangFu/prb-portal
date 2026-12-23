// The world of the tests of the master data in the console (R1-107): the hold world of R1-68 (the
// masters M0 before each test, the admin group M with the staff accounts and their login, the
// candidate app, the file store and the open drives) with the helpers of the 7 routes, the second
// super admin SA2, the profiles C1 to C4, P127 and the drive of the area rules.
import { testPassword } from '@prb/testing';
import type request from 'supertest';
import { expect } from 'vitest';
import { EFR, efrDrive, efrEdit } from './area-world.js';
import { bare, personal, seedVersion, type Cand } from './drive-list-world.js';
import type { Seeded, StaffApiApp } from './duplicate-world.js';
import { useHoldWorld, type HoldStaffName, type HoldWorld, type Row } from './hold-world.js';
import { ADDR1, ADDR2, ADDR3, EDU1, LANG1, type MastersFile } from './profile-world.js';
import { stepOf } from './staff-totp.js';
import {
  SEEDS,
  STAFF_COOKIE,
  loginStaff,
  seedStaffAccount,
  type SendOptions,
} from './staff-world.js';

export { EFR };
export type { HoldWorld, Row, StaffApiApp };

export const MASTER_DATA = '/admin/v1/master-data';
export const VERSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

const CENTRAL = 'prb_central';

type JsonObject = Record<string, unknown>;

export const useMasterWorld = useHoldWorld;

// 1 item of a list.
export interface Item {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  version: string;
  parent: { code: string; nameEn: string } | null;
  district: { code: string; nameEn: string } | null;
  commissionerate: { code: string; nameEn: string } | null;
}

export interface Page {
  items: Item[];
  nextCursor: string | null;
  total: number;
}

export interface Detail {
  row: Item & { list: string };
  parentInactive: boolean;
  use: {
    profiles: number | null;
    residents: number | null;
    subdivisions: { total: number; active: number } | null;
    policeStations: { total: number; active: number } | null;
    driveVersions: { driveCode: string; version: number; state: string }[] | null;
  };
  inactiveBlock: string | null;
}

// GET <base>/<path> with the query. A text query goes out as it is.
export function mget(
  m: StaffApiApp,
  path: string,
  options: SendOptions = {},
  query: Record<string, string> | string = '',
): Promise<request.Response> {
  const text = typeof query === 'string' ? query : new URLSearchParams(query).toString();
  return m.send('get', `${MASTER_DATA}/${path}${text === '' ? '' : `?${text}`}`, options);
}

// The reason of a change when the test gives no other one.
export const REASON = 'Order 12/2026: correction';

// POST <base>/<path>. The body gets REASON when it has no own key reason (undefined: no reason).
// The request starts at once (a supertest request alone starts only at its await).
export async function mpost(
  m: StaffApiApp,
  path: string,
  body: JsonObject,
  options: SendOptions = {},
): Promise<request.Response> {
  return await m.send('post', `${MASTER_DATA}/${path}`, {
    ...options,
    body: { reason: REASON, ...body },
  });
}

// A user of the routes in the session of a staff account.
export interface Reader {
  m: StaffApiApp;
  cookie: string;
  seeded: Seeded;
  post(path: string, body: JsonObject): Promise<request.Response>;
  // POST of a change with the present version of the row (path: `<list>/<code>/<part>`).
  // Expects 200. The new row.
  change(path: string, body: JsonObject): Promise<Item>;
  add(list: string, body: JsonObject): Promise<Item>; // expects 201; names when none are given
  version(path: string): Promise<string>; // the version of the row `<list>/<code>`
  get(path: string, query?: Record<string, string> | string): Promise<request.Response>;
  page(path: string, query?: Record<string, string> | string): Promise<Page>; // expects 200
  detail(path: string): Promise<Detail>; // expects 200
}

export async function reader(w: HoldWorld, name: HoldStaffName = 'PA1'): Promise<Reader> {
  return readerOf(await w.staff(name));
}

// The names of a new row when the test gives no other ones.
export const NAMES = { nameEn: 'New Area', nameBn: 'নতুন এলাকা' };

export function readerOf(session: { m: StaffApiApp; cookie: string; seeded: Seeded }): Reader {
  const { m, cookie, seeded } = session;
  const post: Reader['post'] = (path, body) => mpost(m, path, body, { cookie });
  const rowOf = (res: request.Response, status: number, path: string): Item => {
    expect(res.status, `${path} ${res.text}`).toBe(status);
    expect(Object.keys(res.body as object)).toEqual(['row']);
    return (res.body as { row: Item }).row;
  };
  const version: Reader['version'] = async (path) => {
    const res = await get(path);
    expect(res.status, `${path} ${res.text}`).toBe(200);
    return (res.body as Detail).row.version;
  };
  const get: Reader['get'] = (path, query) => mget(m, path, { cookie }, query);
  const ok = async (path: string, query?: Record<string, string> | string): Promise<unknown> => {
    const res = await get(path, query);
    expect(res.status, `${path} ${res.text}`).toBe(200);
    return res.body;
  };
  return {
    m,
    cookie,
    seeded,
    post,
    version,
    async change(path, body) {
      const row = path.slice(0, path.lastIndexOf('/'));
      return rowOf(await post(path, { version: await version(row), ...body }), 200, path);
    },
    add: async (list, body) => rowOf(await post(list, { ...NAMES, ...body }), 201, list),
    get,
    page: async (path, query) => (await ok(path, query)) as Page,
    detail: async (path) => (await ok(path)) as Detail,
  };
}

// SA2, a second super admin (HoldStaffName does not have it), and its session.
export async function sa2(
  w: HoldWorld,
): Promise<{ m: StaffApiApp; seeded: Seeded; cookie: string }> {
  const { m } = await w.seedStaff('SA1');
  const runtime = m.runtime();
  const seeded = await seedStaffAccount(
    { db: runtime.db, hasher: runtime.hasher, totpKey: runtime.config.totpKey, now: w.now() },
    { ...SEEDS.SA2, password: testPassword('staff') },
  );
  return { m, seeded, cookie: await loginStaff(m, seeded, stepOf(w.now().getTime())) };
}

// A staff session in the session store, with no login (VO1: its role has no login in M).
export async function storeSession(m: StaffApiApp, accountId: string): Promise<string> {
  const { sessions } = m.runtime();
  const made = await sessions.create(accountId, await sessions.generation(accountId));
  if (made === undefined) throw new Error('no session');
  return `${STAFF_COOKIE}=${made.token}`;
}

export const codesOf = (page: Page): string[] => page.items.map((item) => item.code);

// An error answer: exactly error and requestId.
export function refused(res: request.Response, status: number, error: string): void {
  expect(res.status, res.text).toBe(status);
  expect(Object.keys(res.body as object).sort(), res.text).toEqual(['error', 'requestId']);
  expect((res.body as { error: string }).error).toBe(error);
}

// The audit events with an action master.* of the running test.
export async function masterEvents(w: HoldWorld): Promise<Row[]> {
  return (await w.auditEvents()).filter((row) => String(row.action).startsWith('master.'));
}

// The rows of the 5 tables with updated_at (as text with microseconds), as the superuser.
export function masterTables(w: HoldWorld): Promise<Row[]> {
  return w.central(async (c) => {
    const result = await c.query<Row>(
      "select 'state' as list, code, to_jsonb(t)::text as row from state t union all select 'commissionerate', code, to_jsonb(t)::text from commissionerate t union all select 'district', code, to_jsonb(t)::text from district t union all select 'subdivision', code, to_jsonb(t)::text from subdivision t union all select 'police_station', code, to_jsonb(t)::text from police_station t order by 1, 2",
    );
    return result.rows;
  });
}

const TABLES = ['state', 'commissionerate', 'district', 'subdivision', 'police_station'];
const READS = ['master.list_read', 'master.read', 'master.export'];

// The audit_change rows of the 5 tables of the running test.
export async function masterChanges(w: HoldWorld): Promise<Row[]> {
  return (await w.auditChanges()).filter((row) => TABLES.includes(String(row.table_name)));
}

// The audit events of the change routes of the running test.
export async function changeEvents(w: HoldWorld): Promise<Row[]> {
  return (await masterEvents(w)).filter((row) => !READS.includes(String(row.action)));
}

// "No write" of the test-case file: fn changes no row of the 5 tables (also no updated_at) and
// writes no audit_change row for them and no audit event of a change.
export async function noWrite<T>(w: HoldWorld, fn: () => Promise<T>): Promise<T> {
  const state = async () => ({
    rows: await masterTables(w),
    changes: (await masterChanges(w)).length,
    events: (await changeEvents(w)).length,
  });
  const before = await state();
  const result = await fn();
  expect(await state()).toEqual(before);
  return result;
}

// 1 good call of each of the 4 POST routes, each on another row: the path, the body with the
// present version, and the status.
export async function goodCalls(
  staff: Reader,
): Promise<{ path: string; body: JsonObject; status: number }[]> {
  const version = (path: string): Promise<string> => staff.version(path);
  return [
    { path: 'districts', body: { code: 'TD3', ...NAMES }, status: 201 },
    {
      path: 'districts/TD2/names',
      body: {
        nameEn: 'Nadia District',
        nameBn: 'নদিয়া জেলা',
        version: await version('districts/TD2'),
      },
      status: 200,
    },
    {
      path: 'subdivisions/TS12/active',
      body: { active: false, version: await version('subdivisions/TS12') },
      status: 200,
    },
    {
      path: 'police-stations/TP121/unit',
      body: { commissionerate: '17', version: await version('police-stations/TP121') },
      status: 200,
    },
  ];
}

// P127 of the test-case file: M0 and 120 active police stations ZP001 to ZP120 in TS21.
export async function loadP127(w: HoldWorld): Promise<void> {
  const file: MastersFile = w.m0();
  for (let n = 1; n <= 120; n += 1) {
    const number = String(n).padStart(3, '0');
    file.policeStations.push({
      code: `ZP${number}`,
      subdivisionCode: 'TS21',
      nameEn: `Sample PS ${number}`,
      nameBn: `নমুনা থানা ${number}`,
      active: true,
    });
  }
  await w.loadFile(file, 'R1-107 test seed');
}

export type Profiles = Record<'c1' | 'c2' | 'c3' | 'c4', Cand>;

// The profiles C1 to C4 of the test-case file, saved through the candidate routes. C2 is a profile
// from before R1-93: the superuser sets its residence_state_code to null.
export async function seedProfiles(w: HoldWorld): Promise<Profiles> {
  const c = await w.capp();
  const make = async (steps: [Parameters<HoldWorld['put']>[0], JsonObject][]): Promise<Cand> => {
    const made = await bare(w, c, '1995-06-15');
    for (const [version, [section, body]] of steps.entries()) {
      const res = await w.put(section, made.cookie, { version, ...body });
      expect(res.status, `${section} ${res.text}`).toBe(200);
    }
    return made;
  };
  const address = (permanent: { stateCode: string }, communication: object | null): JsonObject => ({
    permanent,
    confirmPermanentStateCode: permanent.stateCode,
    communicationSameAsPermanent: communication === null,
    communication,
  });
  const rest: [Parameters<HoldWorld['put']>[0], JsonObject][] = [
    ['education', { items: EDU1 }],
    ['languages', { items: LANG1 }],
  ];
  const ur = personal('female', 'UR');
  const c1 = await make([['personal', ur], ['address', address(ADDR1, null)], ...rest]);
  const c2 = await make([
    ['personal', ur],
    ['address', address(ADDR1, { ...ADDR1, policeStationCode: 'TP112' })],
    ...rest,
  ]);
  const c3 = await make([['personal', ur], ['address', address(ADDR3, ADDR2)], ...rest]);
  const c4 = await make([
    ['personal', { ...ur, permanentStateCode: 'IN-DL', confirmPermanentStateCode: 'IN-DL' }],
    ...rest,
  ]);
  await w.pg.guardOff(CENTRAL, async (client) => {
    await client.query(
      'update public.candidate_profile set residence_state_code = null where account_id = $1',
      [c2.id],
    );
  });
  return { c1, c2, c3, c4 };
}

const area = (districts: string[], subdivisions: string[]): JsonObject => ({
  field: 'hill_area',
  districts,
  subdivisions,
});

// The 3 versions of the drive t_efr_2024: v1 (published) names TD2, TS11 and TS12; v2 (recorded)
// names TS11; v3 (recorded) has no profileAreas and a label with the text TS11.
export async function areaVersions(w: HoldWorld): Promise<void> {
  await efrDrive(w, (config) => {
    (config.rules as JsonObject).profileAreas = [area(['TD2'], ['TS11', 'TS12'])];
  });
  await seedVersion(w, {
    code: EFR,
    version: 2,
    publish: false,
    edit: efrEdit((config) => {
      const rules = config.rules as JsonObject;
      rules.version = `${EFR}.v2`;
      rules.profileAreas = [area([], ['TS11'])];
    }),
  });
  await seedVersion(w, {
    code: EFR,
    version: 3,
    publish: false,
    edit: efrEdit((config) => {
      const rules = config.rules as JsonObject;
      rules.version = `${EFR}.v3`;
      Reflect.deleteProperty(rules, 'profileAreas');
      const [field] = (rules.form as { fields: { label: { en: string } }[] }).fields;
      if (field === undefined) throw new Error('no field');
      field.label.en = 'Date of birth TS11';
    }),
  });
}
