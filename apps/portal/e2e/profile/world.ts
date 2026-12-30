// The world of the profile tests in the browser (section L of the test-case file): the values of
// the conventions, and the helpers on the services of services.ts (the values PRB_E2E_* of the
// state file). Before each test, reset() makes the state E: no account, no profile row, the
// masters of M0, an empty Redis.
import { readFile } from 'node:fs/promises';
import {
  hashPassword,
  insertAccount,
  type Argon2Params,
  type CandidateAccount,
} from '@prb/accounts';
import {
  checkAuditChain,
  openDatabase,
  parseConnectionUrl,
  withAudit,
  type AuditTable,
  type ChainCheckResult,
} from '@prb/audit';
import { loadMasters } from '@prb/profile';
import { testPassword } from '@prb/testing';
import type { APIResponse, Page } from '@playwright/test';
import { Redis } from 'ioredis';
import { sql, type Kysely } from 'kysely';
import pg from 'pg';
import { E2E_ORIGIN } from './proxy';
import { readState } from './state';

export const ORIGIN = E2E_ORIGIN;
export const T0 = new Date('2026-12-08T10:00:00.000Z');
// The Argon2id settings of design 16.1 (the defaults of the settings).
const ARGON2: Argon2Params = { memoryKib: 19456, timeCost: 2, parallelism: 1 };

export interface AccountInput {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  password: string;
}

// The accounts of R1-06. The passwords are new for each test process.
export const A1: AccountInput = {
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
  password: testPassword('candidate'),
};
export const A2: AccountInput = {
  name: 'SK. RAHAMAN',
  dateOfBirth: '1999-01-31',
  mobile: '9876500002',
  email: 'rahaman@example.test',
  password: testPassword('candidate'),
};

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
// An address in West Bengal (IN-WB): the 2 master codes, no free-text names.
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
// The body of PUT /profile/address for a permanent address with the same communication address:
// the state confirmation is the state of the address (R1-61 P20).
export function addressBody(permanent: {
  stateCode: string;
  [key: string]: unknown;
}): Record<string, unknown> {
  return {
    permanent,
    confirmPermanentStateCode: permanent.stateCode,
    communicationSameAsPermanent: true,
    communication: null,
  };
}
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
// R1-152: the application form takes the 3 exam years of a drive from the profile, so the candidate of
// a drive test has the 3 levels.
export const EDU3 = [
  ...EDU1.map((item) => ({ ...item, year: item.level === 'madhyamik' ? 2011 : 2013 })),
  {
    level: 'graduation',
    board: 'Example University',
    year: 2016,
    rollNumber: null,
    marks: 60,
    grade: null,
  },
];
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

// What FULL adds to OLD, and what a test can change in the row.
export interface FullValues {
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

const OLD_VALUES: FullValues = {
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

export type ProfileSection = 'personal' | 'address' | 'education' | 'languages' | 'aadhaar';
export type Row = Record<string, unknown>;
// A page, or a request context of its own ({ request }): its cookies are those of its context.
export type Requester = Pick<Page, 'request'>;

// 1 message of W (1 line of the message file).
export interface SentMessage {
  channel: 'sms' | 'email';
  to: string;
  text: string;
  subject?: string;
}

export interface ProfileApi {
  put(section: ProfileSection, body: unknown): Promise<APIResponse>;
  // FULL(A) of R1-12 (with the legacy fields of R1-61 P20): PERS1, ADDR1 with communicationSameAsPermanent true, EDU1, LANG1, then the Aadhaar.
  full(aadhaar?: string): Promise<void>;
}

export interface World {
  reset(): Promise<void>;
  seedAccount(input: AccountInput): Promise<CandidateAccount>;
  // POST /candidate/v1/session through page.request: the session cookie of the answer is then in
  // the browser context.
  logIn(page: Requester, input: AccountInput): Promise<void>;
  api(page: Requester): ProfileApi; // the profile PUT routes through page.request
  profileRow(accountId: string): Promise<Row | undefined>; // as prb_migrator
  accountIdOf(registrationNumber: string): Promise<string>; // the ID of the account
  auditEvents(accountId: string): Promise<Row[]>; // the events of the actor, ordered by id
  // The events of the account as the actor or as the object (account.register has no actor),
  // ordered by id.
  accountEvents(accountId: string): Promise<Row[]>;
  // The row OLD of the test-case file of R1-61 (the R1-12 columns only, version 5), and the row
  // FULL (OLD plus the legacy values), both written with SQL as a test seed (no audit row). The
  // account must exist. The row has no Aadhaar number.
  seedOld(accountId: string): Promise<void>;
  // R1-93: writes the category into the row of the account, as a profile from before R1-93 (an
  // address in another state with a reserved category). A test seed: no audit row.
  seedCategory(accountId: string, category: string): Promise<void>;
  seedFull(accountId: string, changes?: Partial<FullValues>): Promise<void>;
  checkChain(): Promise<ChainCheckResult[]>; // audit_link, then checkAuditChain of the 2 tables
  messages(): Promise<SentMessage[]>;
  // BAD(bit) or BAD(k9) of the test-case file on the row of the account, as prb_migrator with
  // prb.actor_id dba-test and prb.reason test. The stored number does not decrypt.
  badAadhaar(accountId: string, kind: 'bit' | 'k9'): Promise<void>;
  // Takes the SELECT right on candidate_profile from prb_app, so each profile read of C gives 500.
  // reset() gives the right back.
  breakProfileRead(): Promise<void>;
  // The secret texts: the 5 Aadhaar values, their spaced forms, KEY1, KEY2, and the hex and
  // base64 forms of each stored ciphertext.
  secretTexts(): Promise<string[]>;
}

// The connections of 1 test worker.
export interface Connections {
  appDb: Kysely<unknown>; // prb_app
  migratorDb: Kysely<unknown>; // prb_migrator
  redis: Redis;
  close(): Promise<void>;
}

const CENTRAL = 'prb_central';
const SESSION = '/candidate/v1/session';
const PROFILE = '/candidate/v1/profile';
const AUDIT_TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
// The masters fixture M0 of packages/profile (planner decision P4).
const M0_FILE = new URL(
  '../../../../packages/profile/test/fixtures/masters-test.json',
  import.meta.url,
);

// A value PRB_E2E_* of the state file of the services.
function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is not set: the setup project of the profile tests did not run`);
  }
  return value;
}

function ignore(): void {
  // The errors of a closed Redis connection.
}

export function openConnections(): Connections {
  const appDb = openDatabase<unknown>(parseConnectionUrl(setting('PRB_E2E_APP_URL')), 2);
  const migratorDb = openDatabase<unknown>(parseConnectionUrl(setting('PRB_E2E_MIGRATOR_URL')), 2);
  const redis = new Redis(setting('PRB_E2E_REDIS_URL'));
  redis.on('error', ignore);
  return {
    appDb,
    migratorDb,
    redis,
    async close() {
      redis.disconnect();
      await Promise.all([appDb.destroy(), migratorDb.destroy()]);
    },
  };
}

// A superuser client of prb_central for the time of fn.
async function asAdmin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return asUser('PRB_E2E_ADMIN_URL', fn);
}

// A client of the URL of the setting for the time of fn.
async function asUser<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: setting(url) });
  client.on('error', ignore);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// Writes OLD or FULL of the test-case file for the account (version 5). A test seed: the triggers
// are off, so no audit row. The row is older than each draft of the tests (R1-147). The subdivision TS11 is the one of the police station TP111.
async function writeRow(accountId: string, values: FullValues, withNew: boolean): Promise<void> {
  const old = [
    { level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null },
    { level: 'higher_secondary', board: 'WBCHSE', year: 2021, rollNumber: null },
  ];
  const education = withNew
    ? [
        { ...old[0], marks: values.marks0, grade: values.grade0 },
        { ...old[1], marks: values.marks1, grade: values.grade1 },
      ]
    : old;
  const languages = [{ language: 'bengali', ability: 'read_write_speak' }];
  await asAdmin(async (c) => {
    await c.query('set session_replication_role = replica');
    await c.query('delete from public.candidate_profile where account_id = $1', [accountId]);
    await c.query(
      "insert into public.candidate_profile (account_id, created_at, updated_at, version, father_name, mother_name, gender, category, marital_status, husband_name, religion, religion_other, community, perm_state_code, perm_line, perm_district_code, perm_subdivision_code, perm_police_station_code, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, education, languages, obc_community) values ($1, '2024-01-01T00:00:00Z', '2024-01-01T00:00:00Z', 5, 'SUBRATA MONDAL', 'MITA MONDAL', 'female', $2, $3, $4, $5, $6, $7, 'IN-WB', '12/3 Station Road, Ushagram', 'TD1', 'TS11', 'TP111', 'Ushagram', '713303', 'Asansol Junction', true, $8::jsonb, $9::jsonb, $10)",
      [
        accountId,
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

export function createWorld(connections: Connections): World {
  const { appDb, migratorDb, redis } = connections;
  let m0Text = '';

  const world: World = {
    async reset() {
      if (m0Text === '') m0Text = await readFile(M0_FILE, 'utf8');
      // No row is changed through the portal: no trigger runs (a test reset, as in
      // apps/api/test/account-world.ts). The first new account is WBPRB26R0000001.
      await asAdmin(async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query('delete from public.candidate_profile');
        // R1-105: the contact change requests refer to the accounts.
        await c.query('delete from public.contact_request');
        await c.query('delete from public.candidate_account');
        await c.query('alter sequence public.candidate_registration_no_seq restart with 1');
        await c.query('delete from public.police_station');
        await c.query('delete from public.subdivision');
        await c.query('delete from public.district');
        await c.query('delete from public.commissionerate');
        await c.query('delete from public.state');
        // breakProfileRead takes this right.
        await c.query('grant select on public.candidate_profile to prb_app');
      });
      await loadMasters(migratorDb, { fileText: m0Text, reason: 'R1-12 e2e seed' });
      await redis.flushdb();
    },
    seedAccount: async (input) => {
      const passwordHash = await hashPassword(input.password, ARGON2);
      return withAudit(
        appDb,
        {
          actorId: null,
          actorRole: 'system',
          action: 'test.seed',
          objectType: 'candidate_account',
          ip: null,
        },
        (trx) =>
          insertAccount(trx, {
            name: input.name,
            dateOfBirth: input.dateOfBirth,
            mobile: input.mobile,
            email: input.email,
            passwordHash,
            now: T0,
          }),
      );
    },
    async logIn(page, input) {
      const res = await page.request.post(SESSION, {
        headers: { origin: ORIGIN },
        data: { login: input.mobile, password: input.password },
      });
      if (res.status() !== 200) throw new Error(`log in: status ${String(res.status())}`);
    },
    api(page) {
      const put = (section: ProfileSection, body: unknown): Promise<APIResponse> =>
        page.request.put(`${PROFILE}/${section}`, {
          headers: { origin: ORIGIN },
          data: withObcCommunity(section, body),
        });
      return {
        put,
        async full(aadhaar = AA1) {
          const steps: [ProfileSection, Record<string, unknown>][] = [
            ['personal', { ...PERS1 }],
            ['address', addressBody(ADDR1)],
            ['education', { items: EDU1 }],
            ['languages', { items: LANG1 }],
            ['aadhaar', { aadhaar }],
          ];
          for (const [index, [section, body]] of steps.entries()) {
            const res = await put(section, { version: index, ...body });
            if (res.status() !== 200) {
              throw new Error(`FULL: ${section} gives ${String(res.status())}`);
            }
          }
        },
      };
    },
    seedOld: (accountId) => writeRow(accountId, OLD_VALUES, false),
    seedCategory: (accountId, category) =>
      asAdmin(async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query(
          "update public.candidate_profile set category = $1, obc_community = case when $1 = 'OBC' then 'kurmi' end where account_id = $2",
          [category, accountId],
        );
      }),
    seedFull: (accountId, changes = {}) =>
      writeRow(
        accountId,
        {
          ...OLD_VALUES,
          maritalStatus: 'married',
          husbandName: 'RAHUL DAS',
          religion: 'hinduism',
          marks0: 78.25,
          grade1: 'A+',
          ...changes,
        },
        true,
      ),
    async profileRow(accountId) {
      const result = await sql<Row>`
        select * from candidate_profile where account_id = ${accountId}`.execute(migratorDb);
      return result.rows[0];
    },
    accountIdOf: (registrationNumber) =>
      asAdmin(async (c) => {
        const result = await c.query<{ id: string }>(
          'select id::text as id from candidate_account where registration_no = $1',
          [registrationNumber],
        );
        const id = result.rows[0]?.id;
        if (id === undefined) throw new Error(`no account ${registrationNumber}`);
        return id;
      }),
    auditEvents: (accountId) =>
      asAdmin(async (c) => {
        const result = await c.query<Row>(
          'select * from audit_event where actor_id = $1 order by id',
          [accountId],
        );
        return result.rows;
      }),
    accountEvents: (accountId) =>
      asAdmin(async (c) => {
        const result = await c.query<Row>(
          'select * from audit_event where actor_id = $1 or object_id = $1 order by id',
          [accountId],
        );
        return result.rows;
      }),
    async checkChain() {
      const url = setting('PRB_E2E_APP_URL');
      const results: ChainCheckResult[] = [];
      for (const table of AUDIT_TABLES) {
        await sql`select audit_link(${table})`.execute(appDb);
        results.push(await checkAuditChain({ url, database: CENTRAL, table }));
      }
      return results;
    },
    async messages() {
      const text = await readFile(setting('PRB_E2E_MESSAGES'), 'utf8');
      return text
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as SentMessage);
    },
    badAadhaar: (accountId, kind) =>
      asUser('PRB_E2E_MIGRATOR_URL', async (c) => {
        await c.query('begin');
        await c.query(
          "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
        );
        const result =
          kind === 'k9'
            ? await c.query(
                "update public.candidate_profile set aadhaar_key_id = 'k9' where account_id = $1::uuid",
                [accountId],
              )
            : await c.query(
                'update public.candidate_profile set aadhaar_ciphertext = set_byte(aadhaar_ciphertext, 20, get_byte(aadhaar_ciphertext, 20) # 1) where account_id = $1::uuid',
                [accountId],
              );
        if (result.rowCount !== 1) {
          await c.query('rollback');
          throw new Error(`BAD(${kind}) changed ${String(result.rowCount)} rows`);
        }
        await c.query('commit');
      }),
    breakProfileRead: () =>
      asAdmin(async (c) => {
        await c.query('revoke select on public.candidate_profile from prb_app');
      }),
    async secretTexts() {
      const stored = await asAdmin(async (c) => {
        const result = await c.query<{ bytes: Buffer }>(
          'select aadhaar_ciphertext as bytes from candidate_profile where aadhaar_ciphertext is not null',
        );
        return result.rows.map((row) => row.bytes);
      });
      return [
        ...AADHAAR_VALUES,
        ...AADHAAR_VALUES.map(spaced),
        setting('PRB_E2E_KEY1'),
        setting('PRB_E2E_KEY2'),
        ...stored.flatMap((bytes) => [bytes.toString('hex'), bytes.toString('base64')]),
      ];
    },
  };
  return world;
}
