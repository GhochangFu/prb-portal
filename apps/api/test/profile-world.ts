// The world of the profile tests of the candidate group (R1-12): the account world of R1-06, and
// before each test no profile row and the masters of M0 (loaded with loadMasters as prb_migrator).
// It also has the values of the conventions of the test-case file and the helpers of the profile
// routes.
import { readFile } from 'node:fs/promises';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import {
  loadAadhaarKeyRing,
  loadMasters,
  type AadhaarKeyRing,
  type MasterLoadResult,
} from '@prb/profile';
import type { AuditWorld } from '@prb/test-world';
import type { TelemetryMemory } from '@prb/telemetry';
import { sql, type Kysely } from 'kysely';
import request from 'supertest';
import { afterAll, expect } from 'vitest';
import {
  IPA,
  ORIGIN,
  UA,
  eventsOf,
  records,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
  type Row,
} from './account-world.js';
import { UUID_V4 } from './helpers.js';

// The routes of the profile and of the masters.
export const PROFILE = '/candidate/v1/profile';
export const MASTERS = '/candidate/v1/masters';

// The values of the conventions of the test-case file.
export const PERS1 = {
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'OBC',
  maritalStatus: 'unmarried',
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
  obcCommunity: 'kurmi',
};
// R1-142: many tests make a personal body from PERS1 (category OBC) with another category, or an OBC
// body of before R1-142. The OBC community of such a body goes with its category. A body with
// another value stays as it is.
export function withObcCommunity(section: string, body: unknown): unknown {
  if (section !== 'personal' || typeof body !== 'object' || body === null) return body;
  const values = body as Record<string, unknown>;
  if (values.category === 'OBC') return { obcCommunity: 'kurmi', ...values };
  const other = ['UR', 'SC', 'ST', 'EWS'].some((category) => category === values.category);
  return other && values.obcCommunity === 'kurmi' ? { ...values, obcCommunity: null } : body;
}
// An address in West Bengal (IN-WB): the 2 master codes, no free-text names. The subdivision comes
// from the police station.
export const ADDR1 = {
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
export const ADDR2 = {
  stateCode: 'IN-WB',
  line: '১২ স্টেশন রোড, কৃষ্ণনগর',
  districtCode: 'TD2',
  districtName: null,
  policeStationCode: 'TP211',
  policeStationName: null,
  postOffice: 'Krishnanagar',
  pinCode: '741101',
  railwayStation: 'Krishnanagar City Junction',
};
// An address in another state (IN-AS): free-text names, no master codes.
export const ADDR3 = {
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
export const EDU1 = [
  {
    level: 'madhyamik',
    board: 'West Bengal Board of Secondary Education',
    year: 2019,
    rollNumber: '0412 1190 0087',
    marks: 60,
    grade: null,
  },
  {
    level: 'higher_secondary',
    board: 'West Bengal Council of Higher Secondary Education',
    year: 2021,
    rollNumber: null,
    marks: 60,
    grade: null,
  },
];
// R1-152: the education of an applicant: the levels that give the 3 year fields of a drive form.
export const eduOf = (madhyamik: number | null, hs: number | null, graduation: number | null) =>
  (
    [
      ['madhyamik', madhyamik],
      ['higher_secondary', hs],
      ['graduation', graduation],
    ] as const
  ).flatMap(([level, year]) =>
    year === null
      ? []
      : [{ level, board: 'Test Board', year, rollNumber: null, marks: 60, grade: null }],
  );
export const EDU3 = eduOf(2011, 2013, 2016);
export const LANG1 = [
  { language: 'bengali', ability: 'read_write_speak' },
  { language: 'nepali', ability: 'none' },
];
// The synthetic Aadhaar values. AAbad has a wrong check digit; AA0 starts with 1.
export const AA1 = '234123412346';
export const AA2 = '987654321012';
export const AA3 = '456789012341';
export const AAbad = '234123412347';
export const AA0 = '123412341234';
const AADHAAR_VALUES = [AA1, AA2, AA3, AAbad, AA0];

// The spaced form of an Aadhaar value: 3 groups of 4 digits.
export function spaced(aadhaar: string): string {
  return `${aadhaar.slice(0, 4)} ${aadhaar.slice(4, 8)} ${aadhaar.slice(8)}`;
}

export interface MastersFileRow {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  districtCode?: string;
  subdivisionCode?: string;
  commissionerateCode?: string | null;
}

// The JSON form of a masters file.
export interface MastersFile {
  states: MastersFileRow[];
  commissionerates: MastersFileRow[];
  districts: MastersFileRow[];
  subdivisions: MastersFileRow[];
  policeStations: MastersFileRow[];
}

export type ProfileSection = 'personal' | 'address' | 'education' | 'languages' | 'aadhaar';

export interface ProfileWorld extends AccountWorld {
  loadFile(file: unknown, reason?: string): Promise<MasterLoadResult>; // loadMasters with the prb_migrator pool
  m0(): MastersFile; // a new copy of the fixture
  // The requests go to the newest app of c() (a new app when the test has none).
  put(
    section: ProfileSection,
    cookie: string | undefined,
    body: unknown,
    options?: { origin?: string | null; headers?: Record<string, string> },
  ): Promise<request.Response>;
  getProfile(cookie: string | undefined): Promise<request.Response>;
  full(cookie: string, aadhaar?: string): Promise<void>;
  profileRow(accountId: string): Promise<Row | undefined>; // as prb_migrator; bytea as Buffer
  ring(): AadhaarKeyRing; // made from the key texts of the world environment
}

// The masters fixture M0 of packages/profile (planner decision P4).
const M0_FILE = new URL(
  '../../../packages/profile/test/fixtures/masters-test.json',
  import.meta.url,
);
const CENTRAL = 'prb_central';

// Registers the hooks of the test file (see useAccountWorld). Before each test: no profile row,
// and the master tables have exactly the rows of M0. The rows of the seed are before the watermark
// of the audit helpers.
export function useProfileWorld(
  options: {
    realClock?: boolean;
    drives?: string[];
    beforeTest?: (pg: AuditWorld) => Promise<void>;
    queueRedis?: 'own' | 'same';
    telemetry?: { memory: TelemetryMemory };
  } = {},
): () => ProfileWorld {
  // The pool of prb_migrator opens at the first test: the PostgreSQL of the account world starts
  // in its own beforeAll.
  let migratorDb: Kysely<unknown> | undefined;
  let m0Text = '';
  const migrator = (): Kysely<unknown> => {
    if (migratorDb === undefined) throw new Error('the profile world did not start');
    return migratorDb;
  };

  const { beforeTest, ...accountOptions } = options;
  const account = useAccountWorld({
    ...accountOptions,
    async beforeTest(pg) {
      migratorDb ??= openDatabase<unknown>(parseConnectionUrl(pg.migratorUrl), 2);
      if (m0Text === '') m0Text = await readFile(M0_FILE, 'utf8');
      // No trigger runs: a test reset, not a change of the portal.
      await pg.guardOff(CENTRAL, async (c) => {
        await c.query('delete from public.candidate_profile');
        await c.query('delete from public.police_station');
        await c.query('delete from public.subdivision');
        await c.query('delete from public.district');
        await c.query('delete from public.commissionerate');
        await c.query('delete from public.state');
      });
      await loadMasters(migrator(), { fileText: m0Text, reason: 'R1-12 test seed' });
      if (beforeTest !== undefined) await beforeTest(pg);
    },
  });

  afterAll(async () => {
    await migratorDb?.destroy();
  });

  // The extensions are added to the account world of each test once.
  const worlds = new WeakMap<AccountWorld, ProfileWorld>();

  return () => {
    const base = account();
    const known = worlds.get(base);
    if (known !== undefined) return known;
    const createApp = base.c.bind(base);
    let last: ApiApp | undefined;
    const app = async (): Promise<ApiApp> => {
      last ??= await createApp();
      return last;
    };
    const extensions: Omit<ProfileWorld, keyof AccountWorld> & Pick<AccountWorld, 'c'> = {
      async c(appOptions) {
        last = await createApp(appOptions);
        return last;
      },
      loadFile: (file, reason = 'R1-12 test') =>
        loadMasters(migrator(), {
          fileText: typeof file === 'string' ? file : JSON.stringify(file),
          reason,
        }),
      m0: () => JSON.parse(m0Text) as MastersFile,
      async put(section, cookie, body, putOptions = {}) {
        const { server } = await app();
        let call = request(server)
          .put(`${PROFILE}/${section}`)
          .set('X-Forwarded-For', IPA)
          .set('User-Agent', UA);
        if (cookie !== undefined) call = call.set('Cookie', cookie);
        const origin = putOptions.origin === undefined ? ORIGIN : putOptions.origin;
        if (origin !== null) call = call.set('Origin', origin);
        for (const [name, value] of Object.entries(putOptions.headers ?? {})) {
          call = call.set(name, value);
        }
        return call.send(withObcCommunity(section, body) as object);
      },
      async getProfile(cookie) {
        const c = await app();
        return c.send('get', PROFILE, cookie === undefined ? {} : { cookie });
      },
      async full(cookie, aadhaar = AA1) {
        const steps: [ProfileSection, Record<string, unknown>][] = [
          ['personal', { ...PERS1 }],
          [
            'address',
            {
              permanent: ADDR1,
              confirmPermanentStateCode: ADDR1.stateCode,
              communicationSameAsPermanent: true,
              communication: null,
            },
          ],
          ['education', { items: EDU1 }],
          ['languages', { items: LANG1 }],
          ['aadhaar', { aadhaar }],
        ];
        for (const [index, [section, body]] of steps.entries()) {
          const res = await self.put(section, cookie, { version: index, ...body });
          expect(res.status, section).toBe(200);
        }
      },
      async profileRow(accountId) {
        const result = await sql<Row>`
          select * from candidate_profile where account_id = ${accountId}`.execute(migrator());
        return result.rows[0];
      },
      ring: () => loadAadhaarKeyRing(base.env),
    };
    const self: ProfileWorld = Object.assign(base, extensions);
    worlds.set(base, self);
    return self;
  };
}

// "No change": the row of candidate_profile (as JSON) and the counts of the audit tables are the
// same before and after fn.
export async function expectNoChange(
  w: ProfileWorld,
  accountId: string,
  fn: () => Promise<void>,
): Promise<void> {
  const rowBefore = JSON.stringify(await w.profileRow(accountId));
  const countsBefore = await w.auditCounts();
  await fn();
  expect(JSON.stringify(await w.profileRow(accountId))).toBe(rowBefore);
  expect(await w.auditCounts()).toStrictEqual(countsBefore);
}

// "The secret texts": the 5 Aadhaar values and their spaced forms, KEY1 and KEY2, and the hex and
// base64 forms of each stored ciphertext.
export async function secretTexts(w: ProfileWorld): Promise<string[]> {
  const keys = (w.env.AADHAAR_ENC_KEYS ?? '').split(',').map((item) => item.split(':')[1] ?? '');
  const stored = await w.central(async (c) => {
    const result = await c.query<{ bytes: Buffer }>(
      'select aadhaar_ciphertext as bytes from candidate_profile where aadhaar_ciphertext is not null',
    );
    return result.rows.map((row) => row.bytes);
  });
  return [
    ...AADHAAR_VALUES,
    ...AADHAAR_VALUES.map(spaced),
    ...keys,
    ...stored.flatMap((bytes) => [bytes.toString('hex'), bytes.toString('base64')]),
  ];
}

// The answer 422 profile_invalid with exactly these field errors.
export function expectFieldErrors(
  res: request.Response,
  fields: { path: string; code: string }[],
): void {
  expect(res.status).toBe(422);
  expect(res.body).toStrictEqual({
    error: 'profile_invalid',
    fields,
    requestId: res.headers['x-request-id'],
  });
  expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
}

// The names of the base fields of the logger (for example level, time, group, msg): the keys of a
// line login_succeeded of R1-06 without its own fields. The app must have a login line.
export function baseFieldNames(c: ApiApp): string[] {
  const line = eventsOf(c, 'login_succeeded')[0];
  if (line === undefined) throw new Error('no line login_succeeded');
  const own = new Set(['accountId', 'loginMasked', 'ip', 'requestId']);
  return Object.keys(line).filter((key) => !own.has(key));
}

// Each value of each log line of the apps except time, as text.
export function logValues(apps: readonly ApiApp[]): string[] {
  return apps.flatMap((c) =>
    records(c).flatMap((line) =>
      Object.entries(line)
        .filter(([key]) => key !== 'time')
        .map(([, value]) => (typeof value === 'string' ? value : JSON.stringify(value))),
    ),
  );
}
