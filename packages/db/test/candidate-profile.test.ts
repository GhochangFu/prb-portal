// R1-12 central migration 0008_candidate_profile: the master tables state, commissionerate,
// district, subdivision and police_station, and the table candidate_profile with the encrypted
// Aadhaar columns (TC-R1-12-07, TC-R1-12-08, TC-R1-12-09, TC-R1-12-80, TC-R1-12-85,
// TC-R1-12-101). packages/db has no API: the rows are made by SQL as prb_migrator with
// prb.actor_id dba-test and prb.reason test. The masters are the rows of M0
// (packages/profile/test/fixtures/masters-test.json), made by SQL.
import { randomBytes, randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditTriggerProblems } from '../src/audit-triggers.js';
import { a1, a2, insertWith, type Account } from './support/accounts.js';
import { withAdmin, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { createLogin } from './support/sql.js';
import {
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  SQL_USER_1,
  startWorld,
  type World,
} from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };
const OTP_DIR = { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD };
const TABLES = [
  'state',
  'commissionerate',
  'district',
  'subdivision',
  'police_station',
  'candidate_profile',
];

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// The rows of M0: code, parent code, English name, Bengali name, active.
type MasterRow = [string, string | null, string, string, boolean];
const STATES: MasterRow[] = [
  ['IN-WB', null, 'West Bengal', 'পশ্চিমবঙ্গ', true],
  ['IN-AS', null, 'Assam', 'আসাম', true],
  ['IN-DL', null, 'Delhi', 'দিল্লি', true],
  ['IN-LD', null, 'Lakshadweep', 'লাক্ষাদ্বীপ', false],
];
// The commissionerates of M0 (made-up codes in the form of a numeric ID), and the commissionerate
// of a police station (null for the other police stations).
const COMMISSIONERATES: MasterRow[] = [
  ['17', null, 'Test Commissionerate Seventeen', 'পরীক্ষা কমিশনারেট সতেরো', true],
  ['19', null, 'Closed Commissionerate', 'বন্ধ কমিশনারেট', false],
];
const COMMISSIONERATE_OF: Record<string, string> = { TP111: '17', TP112: '17' };
const DISTRICTS: MasterRow[] = [
  ['TD1', null, 'Paschim Bardhaman', 'পশ্চিম বর্ধমান', true],
  ['TD2', null, 'Nadia', 'নদিয়া', true],
  ['TD9', null, 'Closed District', 'বন্ধ জেলা', false],
];
const SUBDIVISIONS: MasterRow[] = [
  ['TS11', 'TD1', 'Asansol Sadar', 'আসানসোল সদর', true],
  ['TS12', 'TD1', 'Durgapur', 'দুর্গাপুর', true],
  ['TS19', 'TD1', 'Closed Subdivision', 'বন্ধ মহকুমা', false],
  ['TS21', 'TD2', 'Krishnanagar Sadar', 'কৃষ্ণনগর সদর', true],
  ['TS91', 'TD9', 'Old Subdivision', 'পুরোনো মহকুমা', true],
];
const POLICE_STATIONS: MasterRow[] = [
  ['TP111', 'TS11', 'Asansol (North)', 'আসানসোল (উত্তর)', true],
  ['TP112', 'TS11', 'Asansol (South)', 'আসানসোল (দক্ষিণ)', true],
  ['TP119', 'TS11', 'Closed PS', 'বন্ধ থানা', false],
  ['TP121', 'TS12', 'Durgapur', 'দুর্গাপুর', true],
  ['TP191', 'TS19', 'Hidden PS', 'লুকানো থানা', true],
  ['TP211', 'TS21', 'Kotwali', 'কোতোয়ালি', true],
  ['TP911', 'TS91', 'Old PS', 'পুরোনো থানা', true],
];

// begin, the actor of a change by SQL (dba-test, reason test), fn, commit; as prb_migrator. An
// error of fn rolls back and is thrown as it is.
async function asMigrator<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLogin(world, MIGRATOR, CENTRAL, async (client) => {
    await client.query('begin');
    try {
      await client.query(
        "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
      );
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    }
  });
}

async function seedMasters(client: pg.Client): Promise<void> {
  for (const [code, , nameEn, nameBn, active] of STATES) {
    await client.query(
      'insert into state (code, name_en, name_bn, active) values ($1, $2, $3, $4)',
      [code, nameEn, nameBn, active],
    );
  }
  for (const [code, , nameEn, nameBn, active] of COMMISSIONERATES) {
    await client.query(
      'insert into commissionerate (code, name_en, name_bn, active) values ($1, $2, $3, $4)',
      [code, nameEn, nameBn, active],
    );
  }
  for (const [code, , nameEn, nameBn, active] of DISTRICTS) {
    await client.query(
      'insert into district (code, name_en, name_bn, active) values ($1, $2, $3, $4)',
      [code, nameEn, nameBn, active],
    );
  }
  for (const [code, parent, nameEn, nameBn, active] of SUBDIVISIONS) {
    await client.query(
      'insert into subdivision (code, district_code, name_en, name_bn, active) values ($1, $2, $3, $4, $5)',
      [code, parent, nameEn, nameBn, active],
    );
  }
  for (const [code, parent, nameEn, nameBn, active] of POLICE_STATIONS) {
    await client.query(
      'insert into police_station (code, subdivision_code, commissionerate_code, name_en, name_bn, active) values ($1, $2, $3, $4, $5, $6)',
      [code, parent, COMMISSIONERATE_OF[code] ?? null, nameEn, nameBn, active],
    );
  }
}

// A new central database with all files, the masters of M0 and the accounts.
async function prepare(...accounts: Account[]): Promise<void> {
  await world.stateC();
  await asMigrator(async (client) => {
    await seedMasters(client);
    for (const account of accounts) await insertWith(client, account);
  });
}

type ProfileRow = Record<string, unknown>;

// The 10 columns of an address, after the prefix perm_ or comm_.
const ADDRESS = [
  'state_code',
  'line',
  'district_code',
  'district_name',
  'subdivision_code',
  'police_station_code',
  'police_station_name',
  'post_office',
  'pin_code',
  'railway_station',
];

// A valid profile row: PERS1, ADDR1 with communicationSameAsPermanent true, EDU1, LANG1, no
// Aadhaar, version 5 (the row state of FULL(A) without the Aadhaar).
function validRow(accountId: string, change: ProfileRow = {}): ProfileRow {
  return {
    account_id: accountId,
    version: 5,
    father_name: 'SUBRATA MONDAL',
    mother_name: 'MITA MONDAL',
    gender: 'female',
    category: 'OBC',
    aadhaar_ciphertext: null,
    aadhaar_key_id: null,
    perm_state_code: 'IN-WB',
    perm_line: '12/3 Station Road, Ushagram',
    perm_district_code: 'TD1',
    perm_district_name: null,
    perm_subdivision_code: 'TS11',
    perm_police_station_code: 'TP111',
    perm_police_station_name: null,
    perm_post_office: 'Ushagram',
    perm_pin_code: '713303',
    perm_railway_station: 'Asansol Junction',
    comm_same_as_perm: true,
    education: JSON.stringify([
      {
        level: 'madhyamik',
        board: 'West Bengal Board of Secondary Education',
        year: 2019,
        rollNumber: '0412 1190 0087',
      },
      {
        level: 'higher_secondary',
        board: 'West Bengal Council of Higher Secondary Education',
        year: 2021,
        rollNumber: null,
      },
    ]),
    languages: JSON.stringify([
      { language: 'bengali', ability: 'read_write_speak' },
      { language: 'nepali', ability: 'none' },
    ]),
    ...change,
  };
}

// ADDR2 as the address for communication.
const COMM_ADDR2: ProfileRow = {
  comm_state_code: 'IN-WB',
  comm_line: '১২ স্টেশন রোড, কৃষ্ণনগর',
  comm_district_code: 'TD2',
  comm_subdivision_code: 'TS21',
  comm_police_station_code: 'TP211',
  comm_post_office: 'Krishnanagar',
  comm_pin_code: '741101',
  comm_railway_station: 'Krishnanagar City Junction',
};

// The columns of an insert, in the order of the parameters of insertProfile.
const INSERT_COLUMNS = [
  'account_id',
  'version',
  'father_name',
  'mother_name',
  'gender',
  'category',
  'aadhaar_ciphertext',
  'aadhaar_key_id',
  ...ADDRESS.map((name) => `perm_${name}`),
  'comm_same_as_perm',
  ...ADDRESS.map((name) => `comm_${name}`),
  'education',
  'languages',
];

// 1 fixed SQL text; each value is a parameter (a column that the row does not have is null).
function insertProfile(client: pg.Client, row: ProfileRow): Promise<unknown> {
  for (const key of Object.keys(row)) expect(INSERT_COLUMNS).toContain(key);
  return client.query(
    'insert into candidate_profile (account_id, version, father_name, mother_name, gender, category, aadhaar_ciphertext, aadhaar_key_id, perm_state_code, perm_line, perm_district_code, perm_district_name, perm_subdivision_code, perm_police_station_code, perm_police_station_name, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, comm_state_code, comm_line, comm_district_code, comm_district_name, comm_subdivision_code, comm_police_station_code, comm_police_station_name, comm_post_office, comm_pin_code, comm_railway_station, education, languages) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31)',
    INSERT_COLUMNS.map((column) => row[column] ?? null),
  );
}

// The profile row as JSON text, and the counts of audit_event and audit_change (as the superuser).
async function rowState(accountId: string): Promise<unknown> {
  return withAdmin(world, CENTRAL, async (client) => {
    const row = await client.query<{ row: unknown }>(
      'select to_jsonb(p)::text as row from candidate_profile p where account_id = $1',
      [accountId],
    );
    const counts = await client.query(
      'select (select count(*)::int from audit_event) as events, (select count(*)::int from audit_change) as changes',
    );
    return { rows: row.rows, counts: counts.rows };
  });
}

// The SQLSTATE and the constraint name of a rejected query.
async function refusal(promise: Promise<unknown>): Promise<{ code: unknown; constraint: unknown }> {
  const error = await rejection(promise);
  if (typeof error !== 'object' || error === null)
    return { code: undefined, constraint: undefined };
  return {
    code: 'code' in error ? error.code : undefined,
    constraint: 'constraint' in error ? error.constraint : undefined,
  };
}

// The newest audit_change row of candidate_profile, and the count of these rows (as the superuser).
async function lastProfileChange(): Promise<{
  count: number;
  last: { operation: string; db_user: string } | undefined;
}> {
  return withAdmin(world, CENTRAL, async (client) => {
    const rows = await client.query<{ operation: string; db_user: string }>(
      "select operation, db_user from audit_change where table_name = 'candidate_profile' order by id desc",
    );
    return { count: rows.rows.length, last: rows.rows[0] };
  });
}

// The rows of the master tables as JSON text, and the counts of audit_event and audit_change (as
// the superuser). Each statement is a fixed text.
async function mastersState(): Promise<unknown> {
  return withAdmin(world, CENTRAL, async (client) => {
    const rows = await client.query(
      'select (select jsonb_agg(to_jsonb(t) order by t.code)::text from state t) as state, (select jsonb_agg(to_jsonb(t) order by t.code)::text from commissionerate t) as commissionerate, (select jsonb_agg(to_jsonb(t) order by t.code)::text from police_station t) as police_station',
    );
    const counts = await client.query(
      'select (select count(*)::int from audit_event) as events, (select count(*)::int from audit_change) as changes',
    );
    return { rows: rows.rows, counts: counts.rows };
  });
}

// The newest audit_change row (as the superuser).
async function lastChange(): Promise<{
  count: number;
  last: { table_name: string; operation: string; db_user: string; new_row: unknown } | undefined;
}> {
  return withAdmin(world, CENTRAL, async (client) => {
    const rows = await client.query<{
      table_name: string;
      operation: string;
      db_user: string;
      new_row: unknown;
    }>('select table_name, operation, db_user, new_row from audit_change order by id desc');
    return { count: rows.rows.length, last: rows.rows[0] };
  });
}

function open(database: string): Kysely<unknown> {
  const url = new URL(world.adminUrl);
  url.pathname = `/${database}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
  pool.on('error', () => undefined);
  return new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
}

// sql_user_1 (member of prb_read) with CONNECT on prb_central. The role is server-wide.
async function ensureSqlUser(): Promise<void> {
  await withAdmin(world, 'postgres', async (admin) => {
    const found = await admin.query("select 1 from pg_roles where rolname = 'sql_user_1'");
    if (found.rows.length === 0) await createLogin(admin, SQL_USER_1, 'prb_read');
    await admin.query('grant connect on database prb_central to sql_user_1');
  });
}

// column, type, null allowed (in the order of the table)
type Column = [string, string, boolean];
const STAMPS: Column[] = [
  ['created_at', 'timestamp with time zone', false],
  ['updated_at', 'timestamp with time zone', false],
];
const MASTER_NAMES: Column[] = [
  ['name_en', 'text', false],
  ['name_bn', 'text', false],
  ['active', 'boolean', false],
];
const COLUMNS: Record<string, Column[]> = {
  state: [['code', 'text', false], ...MASTER_NAMES, ...STAMPS],
  commissionerate: [['code', 'text', false], ...MASTER_NAMES, ...STAMPS],
  district: [['code', 'text', false], ...MASTER_NAMES, ...STAMPS],
  subdivision: [
    ['code', 'text', false],
    ['district_code', 'text', false],
    ...MASTER_NAMES,
    ...STAMPS,
  ],
  police_station: [
    ['code', 'text', false],
    ['subdivision_code', 'text', false],
    ['commissionerate_code', 'text', true],
    ...MASTER_NAMES,
    ...STAMPS,
  ],
  candidate_profile: [
    ['account_id', 'uuid', false],
    ['version', 'integer', false],
    ['father_name', 'text', true],
    ['mother_name', 'text', true],
    ['gender', 'text', true],
    ['category', 'text', true],
    ['aadhaar_ciphertext', 'bytea', true],
    ['aadhaar_key_id', 'text', true],
    ...ADDRESS.map((name): Column => [`perm_${name}`, 'text', true]),
    ['comm_same_as_perm', 'boolean', true],
    ...ADDRESS.map((name): Column => [`comm_${name}`, 'text', true]),
    ['education', 'jsonb', false],
    ['languages', 'jsonb', false],
    ...STAMPS,
    // R1-61 (0024): the legacy fields, added at the end of the table.
    ['marital_status', 'text', true],
    ['husband_name', 'text', true],
    ['religion', 'text', true],
    ['religion_other', 'text', true],
    ['community', 'text', true],
    // R1-93 (0030): the locked state of permanent residence.
    ['residence_state_code', 'text', true],
    // R1-142 (0041): the OBC community.
    ['obc_community', 'text', true],
  ],
};

// The deparsed text of a list of columns of an address (pg_get_constraintdef).
const list = (a: string, names: string[]): string => names.map((n) => `${a}_${n}`).join(', ');
const ALL = (a: string): string => list(a, ADDRESS);
const REQUIRED = (a: string): string =>
  list(a, ['state_code', 'line', 'post_office', 'pin_code', 'railway_station']);
const CODES = (a: string): string =>
  list(a, ['district_code', 'subdivision_code', 'police_station_code']);
const NAMES = (a: string): string => list(a, ['district_name', 'police_station_name']);
const length = (column: string): string =>
  `CHECK (((char_length(${column}) >= 1) AND (char_length(${column}) <= 100)))`;

// The constraints of 1 address that have the same text for perm_ and comm_ (in name order of the
// constraint after the prefix).
function addressConstraints(a: string): [string, string][] {
  return [
    [`candidate_profile_${a}_district_name_check`, length(`${a}_district_name`)],
    [
      `candidate_profile_${a}_other_state_check`,
      `CHECK (((${a}_state_code IS NULL) OR (${a}_state_code = 'IN-WB'::text) OR ((num_nonnulls(${CODES(a)}) = 0) AND (num_nonnulls(${NAMES(a)}) = 2))))`,
    ],
    [`candidate_profile_${a}_pin_code_check`, `CHECK ((${a}_pin_code ~ '^[1-9][0-9]{5}$'::text))`],
    [
      `candidate_profile_${a}_police_station_fkey`,
      `FOREIGN KEY (${a}_police_station_code, ${a}_subdivision_code) REFERENCES police_station(code, subdivision_code)`,
    ],
    [`candidate_profile_${a}_police_station_name_check`, length(`${a}_police_station_name`)],
    [`candidate_profile_${a}_state_fkey`, `FOREIGN KEY (${a}_state_code) REFERENCES state(code)`],
    [
      `candidate_profile_${a}_subdivision_fkey`,
      `FOREIGN KEY (${a}_subdivision_code, ${a}_district_code) REFERENCES subdivision(code, district_code)`,
    ],
    [
      `candidate_profile_${a}_wb_check`,
      `CHECK (((${a}_state_code IS DISTINCT FROM 'IN-WB'::text) OR ((num_nonnulls(${CODES(a)}) = 3) AND (num_nonnulls(${NAMES(a)}) = 0))))`,
    ],
  ];
}

const CONSTRAINTS: Record<string, [string, string][]> = {
  state: [
    ['state_code_check', "CHECK ((code ~ '^IN-[A-Z0-9]{2}$'::text))"],
    [
      'state_name_bn_check',
      'CHECK (((char_length(name_bn) >= 1) AND (char_length(name_bn) <= 100)))',
    ],
    [
      'state_name_en_check',
      'CHECK (((char_length(name_en) >= 1) AND (char_length(name_en) <= 100)))',
    ],
    ['state_pkey', 'PRIMARY KEY (code)'],
  ],
  district: [
    ['district_code_check', "CHECK ((code ~ '^[A-Z0-9]{1,16}$'::text))"],
    [
      'district_name_bn_check',
      'CHECK (((char_length(name_bn) >= 1) AND (char_length(name_bn) <= 100)))',
    ],
    [
      'district_name_en_check',
      'CHECK (((char_length(name_en) >= 1) AND (char_length(name_en) <= 100)))',
    ],
    ['district_pkey', 'PRIMARY KEY (code)'],
  ],
  subdivision: [
    ['subdivision_code_check', "CHECK ((code ~ '^[A-Z0-9]{1,16}$'::text))"],
    ['subdivision_code_district_code_key', 'UNIQUE (code, district_code)'],
    ['subdivision_district_code_fkey', 'FOREIGN KEY (district_code) REFERENCES district(code)'],
    [
      'subdivision_name_bn_check',
      'CHECK (((char_length(name_bn) >= 1) AND (char_length(name_bn) <= 100)))',
    ],
    [
      'subdivision_name_en_check',
      'CHECK (((char_length(name_en) >= 1) AND (char_length(name_en) <= 100)))',
    ],
    ['subdivision_pkey', 'PRIMARY KEY (code)'],
  ],
  commissionerate: [
    ['commissionerate_code_check', "CHECK ((code ~ '^[A-Z0-9]{1,16}$'::text))"],
    [
      'commissionerate_name_bn_check',
      'CHECK (((char_length(name_bn) >= 1) AND (char_length(name_bn) <= 100)))',
    ],
    [
      'commissionerate_name_en_check',
      'CHECK (((char_length(name_en) >= 1) AND (char_length(name_en) <= 100)))',
    ],
    ['commissionerate_pkey', 'PRIMARY KEY (code)'],
  ],
  police_station: [
    ['police_station_code_check', "CHECK ((code ~ '^[A-Z0-9]{1,16}$'::text))"],
    ['police_station_code_subdivision_code_key', 'UNIQUE (code, subdivision_code)'],
    [
      'police_station_commissionerate_code_fkey',
      'FOREIGN KEY (commissionerate_code) REFERENCES commissionerate(code)',
    ],
    [
      'police_station_name_bn_check',
      'CHECK (((char_length(name_bn) >= 1) AND (char_length(name_bn) <= 100)))',
    ],
    [
      'police_station_name_en_check',
      'CHECK (((char_length(name_en) >= 1) AND (char_length(name_en) <= 100)))',
    ],
    ['police_station_pkey', 'PRIMARY KEY (code)'],
    [
      'police_station_subdivision_code_fkey',
      'FOREIGN KEY (subdivision_code) REFERENCES subdivision(code)',
    ],
  ],
  candidate_profile: (
    [
      [
        'candidate_profile_aadhaar_check',
        'CHECK (((aadhaar_ciphertext IS NULL) = (aadhaar_key_id IS NULL)))',
      ],
      [
        'candidate_profile_aadhaar_key_id_check',
        "CHECK (((aadhaar_key_id IS NULL) OR (aadhaar_key_id ~ '^[a-z0-9]{1,16}$'::text)))",
      ],
      [
        'candidate_profile_aadhaar_length_check',
        'CHECK (((aadhaar_ciphertext IS NULL) OR (octet_length(aadhaar_ciphertext) = 40)))',
      ],
      [
        'candidate_profile_account_id_fkey',
        'FOREIGN KEY (account_id) REFERENCES candidate_account(id)',
      ],
      [
        'candidate_profile_comm_none_check',
        `CHECK (((comm_same_as_perm IS NOT NULL) OR (num_nonnulls(${ALL('comm')}) = 0)))`,
      ],
      [
        'candidate_profile_comm_other_check',
        `CHECK (((comm_same_as_perm IS NOT FALSE) OR (num_nonnulls(${REQUIRED('comm')}) = 5)))`,
      ],
      [
        'candidate_profile_comm_same_check',
        `CHECK (((comm_same_as_perm IS NOT TRUE) OR (num_nonnulls(${ALL('comm')}) = 0)))`,
      ],
      ...addressConstraints('comm'),
      [
        'candidate_profile_perm_check',
        `CHECK ((num_nonnulls(${REQUIRED('perm')}) = ANY (ARRAY[0, 5])))`,
      ],
      [
        'candidate_profile_perm_no_state_check',
        `CHECK (((perm_state_code IS NOT NULL) OR (num_nonnulls(${list('perm', ['district_code', 'district_name', 'subdivision_code', 'police_station_code', 'police_station_name'])}) = 0)))`,
      ],
      ...addressConstraints('perm'),
      ['candidate_profile_pkey', 'PRIMARY KEY (account_id)'],
      ['candidate_profile_version_check', 'CHECK ((version >= 1))'],
      // R1-61 (0024): the checks of the legacy fields.
      [
        'candidate_profile_community_check',
        "CHECK (((community IS NULL) OR (community = ANY (ARRAY['garwali'::text, 'gorkha'::text])) OR ((community = 'rajbansi'::text) AND (category = 'SC'::text))))",
      ],
      [
        'candidate_profile_husband_name_check',
        "CHECK (((husband_name IS NULL) OR ((marital_status = 'married'::text) AND ((char_length(husband_name) >= 1) AND (char_length(husband_name) <= 45)))))",
      ],
      [
        'candidate_profile_marital_status_check',
        "CHECK (((marital_status IS NULL) OR (marital_status = ANY (ARRAY['unmarried'::text, 'married'::text]))))",
      ],
      [
        'candidate_profile_religion_check',
        "CHECK (((religion IS NULL) OR (religion = ANY (ARRAY['hinduism'::text, 'islam'::text, 'christianity'::text, 'sikhism'::text, 'jainism'::text, 'buddhism'::text, 'jewish'::text, 'other'::text]))))",
      ],
      [
        'candidate_profile_religion_other_check',
        "CHECK ((((religion_other IS NULL) AND (religion IS DISTINCT FROM 'other'::text)) OR ((religion = 'other'::text) AND (religion_other IS NOT NULL) AND ((char_length(religion_other) >= 1) AND (char_length(religion_other) <= 30)))))",
      ],
      // R1-142 (0041): the OBC community, only with the category OBC.
      [
        'candidate_profile_obc_community_check',
        "CHECK (((obc_community IS NULL) OR ((NOT (category IS DISTINCT FROM 'OBC'::text)) AND (obc_community ~ '^[a-z_]{2,40}$'::text))))",
      ],
      // R1-93 (0030): the locked state of permanent residence.
      [
        'candidate_profile_residence_state_check',
        'CHECK (((residence_state_code IS NULL) OR (perm_state_code IS NULL) OR (perm_state_code = residence_state_code)))',
      ],
      [
        'candidate_profile_residence_state_fkey',
        'FOREIGN KEY (residence_state_code) REFERENCES state(code)',
      ],
    ] satisfies [string, string][]
  ).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
};

// The columns of the public schema whose name has "key": each is a name of a key, not a key.
// audit_change.row_key holds the primary key values of a changed row; audit_copy.object_key and drive_official_pdf.object_key hold
// the name of a stored object; candidate_profile.aadhaar_key_id holds the ID of an Aadhaar key.
const KEY_NAMED_COLUMNS = [
  'audit_change.row_key',
  'audit_copy.object_key',
  'candidate_profile.aadhaar_key_id',
  'drive_official_pdf.object_key',
];

describe('R1-12 the central tables of the candidate profile', () => {
  it('TC-R1-12-07 the 6 tables have the columns, the keys, the checks and the triggers', async () => {
    await world.stateC();
    await withAdmin(world, CENTRAL, async (client) => {
      for (const table of TABLES) {
        const columns = await client.query<{
          column_name: string;
          type: string;
          nullable: boolean;
        }>(
          "select column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
          [table],
        );
        expect(
          columns.rows.map((r) => [r.column_name, r.type, r.nullable]),
          table,
        ).toEqual(COLUMNS[table]);

        const constraints = await client.query<{ name: string; definition: string }>(
          'select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = $1::regclass and contype <> \'n\' order by conname collate "C"',
          [`public.${table}`],
        );
        expect(
          constraints.rows.map((r) => [r.name, r.definition]),
          table,
        ).toEqual(CONSTRAINTS[table]);

        const owner = await client.query(
          'select pg_get_userbyid(relowner) as owner from pg_class where oid = $1::regclass',
          [`public.${table}`],
        );
        expect(owner.rows, table).toEqual([{ owner: 'prb_owner' }]);

        // The triggers that are not internal: name, enabled, arguments (each ends with a 0 byte).
        const triggers = await client.query<{ name: string; enabled: string; args: string }>(
          'select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, \'escape\') as args from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal order by t.tgname collate "C"',
          [`public.${table}`],
        );
        const key = table === 'candidate_profile' ? 'account_id\\000' : 'code\\000';
        // R1-08 (0010_duplicate_check): a new father's name makes a work item of the check.
        const enqueue =
          table === 'candidate_profile'
            ? [{ name: 'duplicate_check_enqueue', enabled: 'O', args: '' }]
            : [];
        expect(triggers.rows, table).toEqual([
          { name: 'audit_delete_guard', enabled: 'O', args: '' },
          { name: 'audit_row', enabled: 'O', args: key },
          { name: 'audit_truncate', enabled: 'O', args: '' },
          ...enqueue,
        ]);
      }

      expect(TABLES).toHaveLength(6);
      // The code checks: the ISO form for a state, 1 to 16 capital letters or digits for the
      // other masters.
      const definitions = await client.query<{ name: string; definition: string }>(
        "select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conname in ('state_code_check', 'commissionerate_code_check', 'district_code_check', 'subdivision_code_check', 'police_station_code_check', 'police_station_commissionerate_code_fkey') order by conname collate \"C\"",
      );
      const definition = new Map(definitions.rows.map((r) => [r.name, r.definition]));
      expect(definition.get('state_code_check')).toContain("'^IN-[A-Z0-9]{2}$'");
      for (const name of [
        'commissionerate_code_check',
        'district_code_check',
        'subdivision_code_check',
        'police_station_code_check',
      ]) {
        expect(definition.get(name), name).toContain("'^[A-Z0-9]{1,16}$'");
      }
      // The commissionerate of a police station: text, null allowed, a key of commissionerate.
      expect(COLUMNS.police_station).toContainEqual(['commissionerate_code', 'text', true]);
      expect(definition.get('police_station_commissionerate_code_fkey')).toBe(
        'FOREIGN KEY (commissionerate_code) REFERENCES commissionerate(code)',
      );

      // The profile has no column of the account (owner decision 1), no column for a key, no
      // column for the last 4 digits of Aadhaar and no column of a commissionerate.
      const profile = (COLUMNS.candidate_profile ?? []).map(([name]) => name);
      for (const name of ['name', 'date_of_birth', 'mobile', 'email', 'aadhaar_last4']) {
        expect(profile).not.toContain(name);
      }
      expect(profile.filter((name) => name.includes('commissionerate'))).toEqual([]);
      // The state, the district, the subdivision and the police station of each address: 4 text
      // code columns; the district name and the police station name: 2 text columns.
      const codes = (COLUMNS.candidate_profile ?? []).filter(([name]) =>
        /^(perm|comm)_((state|district|subdivision|police_station)_code|(district|police_station)_name)$/.test(
          name,
        ),
      );
      expect(codes.map(([name, type]) => [name, type])).toEqual([
        ['perm_state_code', 'text'],
        ['perm_district_code', 'text'],
        ['perm_district_name', 'text'],
        ['perm_subdivision_code', 'text'],
        ['perm_police_station_code', 'text'],
        ['perm_police_station_name', 'text'],
        ['comm_state_code', 'text'],
        ['comm_district_code', 'text'],
        ['comm_district_name', 'text'],
        ['comm_subdivision_code', 'text'],
        ['comm_police_station_code', 'text'],
        ['comm_police_station_name', 'text'],
      ]);

      // No table of the central database has a column that holds a key or a secret.
      const all = await client.query<{ name: string }>(
        "select table_name || '.' || column_name as name from information_schema.columns where table_schema = 'public' order by (table_name || '.' || column_name) collate \"C\"",
      );
      const names = all.rows.map((r) => r.name);
      expect(names.length).toBeGreaterThan(50);
      expect(names.filter((n) => /key/.test(n.slice(n.indexOf('.') + 1)))).toEqual(
        KEY_NAMED_COLUMNS,
      );
      // R1-07: the only such column is the encrypted authenticator secret of the staff accounts
      // (AES-256-GCM; the audit trigger writes a marker in place of its value).
      expect(names.filter((n) => /secret/.test(n))).toEqual(['staff_account.totp_secret_enc']);

      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });
    const admin = open(CENTRAL);
    try {
      expect(await auditTriggerProblems(admin)).toEqual([]);
    } finally {
      await admin.destroy();
    }
  });

  it('TC-R1-12-08 the logins have only the rights they need', async () => {
    const account = a1();
    await prepare(account);
    await asMigrator((client) =>
      insertProfile(
        client,
        validRow(account.id, { aadhaar_ciphertext: randomBytes(40), aadhaar_key_id: 'k2' }),
      ),
    );
    await ensureSqlUser();
    const before = await rowState(account.id);

    await withLogin(world, APP, CENTRAL, async (app) => {
      const refused: [string, () => Promise<unknown>][] = [
        [
          'insert state',
          () =>
            app.query(
              "insert into state (code, name_en, name_bn, active) values ('IN-TX', 'X', 'X', true)",
            ),
        ],
        [
          'insert commissionerate',
          () =>
            app.query(
              "insert into commissionerate (code, name_en, name_bn, active) values ('20', 'X', 'X', true)",
            ),
        ],
        [
          'insert district',
          () =>
            app.query(
              "insert into district (code, name_en, name_bn, active) values ('TX1', 'X', 'X', true)",
            ),
        ],
        [
          'insert subdivision',
          () =>
            app.query(
              "insert into subdivision (code, district_code, name_en, name_bn, active) values ('TX1', 'TD1', 'X', 'X', true)",
            ),
        ],
        [
          'insert police_station',
          () =>
            app.query(
              "insert into police_station (code, subdivision_code, name_en, name_bn, active) values ('TX1', 'TS11', 'X', 'X', true)",
            ),
        ],
        ['update state', () => app.query("update state set name_en = 'X'")],
        ['update commissionerate', () => app.query("update commissionerate set name_en = 'X'")],
        ['update district', () => app.query("update district set name_en = 'X'")],
        ['update subdivision', () => app.query("update subdivision set name_en = 'X'")],
        ['update police_station', () => app.query("update police_station set name_en = 'X'")],
        ['delete state', () => app.query('delete from state')],
        ['delete commissionerate', () => app.query('delete from commissionerate')],
        ['delete district', () => app.query('delete from district')],
        ['delete subdivision', () => app.query('delete from subdivision')],
        ['delete police_station', () => app.query('delete from police_station')],
        ['delete candidate_profile', () => app.query('delete from candidate_profile')],
        ['truncate candidate_profile', () => app.query('truncate candidate_profile')],
        ['select commissionerate', () => app.query('select * from commissionerate')],
        [
          'update account_id',
          () => app.query('update candidate_profile set account_id = $1', [randomUUID()]),
        ],
      ];
      for (const [label, statement] of refused) {
        expect(await sqlState(statement()), label).toBe('42501');
      }
      const reads: [string, () => Promise<pg.QueryResult>][] = [
        ['state', () => app.query('select * from state')],
        ['district', () => app.query('select * from district')],
        ['subdivision', () => app.query('select * from subdivision')],
        ['police_station', () => app.query('select * from police_station')],
        ['candidate_profile', () => app.query('select * from candidate_profile')],
      ];
      for (const [table, read] of reads) {
        expect((await read()).rows.length, table).toBeGreaterThan(0);
      }
    });

    await withLogin(world, SQL_USER_1, CENTRAL, async (reader) => {
      expect(await sqlState(reader.query('select * from candidate_profile'))).toBe('42501');
      expect(await sqlState(reader.query('select aadhaar_ciphertext from candidate_profile'))).toBe(
        '42501',
      );
      const allowed = await reader.query(
        'select father_name, aadhaar_key_id from candidate_profile',
      );
      expect(allowed.rows).toEqual([{ father_name: 'SUBRATA MONDAL', aadhaar_key_id: 'k2' }]);
      expect((await reader.query('select code from state')).rows).toHaveLength(4);
      expect((await reader.query('select code from commissionerate')).rows).toHaveLength(2);
      expect((await reader.query('select * from district')).rows).toHaveLength(3);
      expect((await reader.query('select * from subdivision')).rows).toHaveLength(5);
      expect((await reader.query('select * from police_station')).rows).toHaveLength(7);
    });

    await withLogin(world, OTP_DIR, CENTRAL, async (otp) => {
      expect(await sqlState(otp.query('select * from state'))).toBe('42501');
      expect(await sqlState(otp.query('select * from commissionerate'))).toBe('42501');
      expect(await sqlState(otp.query('select * from district'))).toBe('42501');
      expect(await sqlState(otp.query('select * from subdivision'))).toBe('42501');
      expect(await sqlState(otp.query('select * from police_station'))).toBe('42501');
      expect(await sqlState(otp.query('select * from candidate_profile'))).toBe('42501');
    });

    expect(await rowState(account.id)).toEqual(before);
  });

  it('TC-R1-12-80 the database refuses a wrong length and a wrong key ID', async () => {
    const account = a1();
    await prepare(account);
    const u1 = account.id;
    const start = randomBytes(40);
    await asMigrator((client) =>
      insertProfile(client, validRow(u1, { aadhaar_ciphertext: start, aadhaar_key_id: 'k2' })),
    );
    // 1 fixed SQL text: the 2 Aadhaar columns of the row of u1.
    const update = (bytes: Buffer | null, keyId: string | null): Promise<pg.QueryResult> =>
      asMigrator((client) =>
        client.query(
          'update candidate_profile set aadhaar_ciphertext = $2, aadhaar_key_id = $3 where account_id = $1',
          [u1, bytes, keyId],
        ),
      );

    const LENGTH = 'candidate_profile_aadhaar_length_check';
    const KEY_ID = 'candidate_profile_aadhaar_key_id_check';
    const BOTH = 'candidate_profile_aadhaar_check';
    const cases: [string, Buffer | null, string | null, string | null][] = [
      ['(a)', randomBytes(39), 'k2', LENGTH],
      ['(b)', randomBytes(41), 'k2', LENGTH],
      ['(c)', Buffer.alloc(0), 'k2', LENGTH],
      ['(d)', randomBytes(40), 'k2', null],
      ['(e)', start, 'K2', KEY_ID],
      ['(f)', start, 'k-2', KEY_ID],
      ['(g)', start, 'k_2', KEY_ID],
      ['(h)', start, 'abcdefghijklmnopq', KEY_ID],
      ['(i)', start, 'abcdefghijklmnop', null],
      ['(j)', start, '', KEY_ID],
      ['(k)', start, 'k2 ', KEY_ID],
      ['(l)', null, 'k2', BOTH],
      ['(m)', null, null, null],
      ['(n)', start, null, BOTH],
    ];
    for (const [label, bytes, keyId, constraint] of cases) {
      const before = await rowState(u1);
      const audit = await lastProfileChange();
      if (constraint === null) {
        const result = await update(bytes, keyId);
        expect(result.rowCount, label).toBe(1);
        const after = await lastProfileChange();
        expect(after.count, label).toBe(audit.count + 1);
        expect(after.last, label).toEqual({ operation: 'UPDATE', db_user: 'prb_migrator' });
        // Back to the start state.
        await update(start, 'k2');
      } else {
        expect(await refusal(update(bytes, keyId)), label).toEqual({ code: '23514', constraint });
        expect(await rowState(u1), label).toEqual(before);
      }
    }
  });

  it('TC-R1-12-85 the database checks the state rules of an address', async () => {
    // An address of another state (ADDR3 with IN-AS): the 3 codes null and the 2 names.
    const assam = (a: string): ProfileRow => ({
      [`${a}_state_code`]: 'IN-AS',
      [`${a}_line`]: '45 Lake View Road',
      [`${a}_district_code`]: null,
      [`${a}_district_name`]: 'Sample District',
      [`${a}_subdivision_code`]: null,
      [`${a}_police_station_code`]: null,
      [`${a}_police_station_name`]: 'Sample Town',
      [`${a}_post_office`]: 'Sample Town',
      [`${a}_pin_code`]: '560001',
      [`${a}_railway_station`]: 'Sample Town Halt',
    });
    const NO_CODES = {
      perm_district_code: null,
      perm_subdivision_code: null,
      perm_police_station_code: null,
    };
    const NAMES = {
      perm_district_name: 'Sample District',
      perm_police_station_name: 'Sample Town',
    };

    // Each case from no row: a new central database with M0 and the account u2.
    const accepted = async (label: string, row: (u2: string) => ProfileRow): Promise<void> => {
      const account = a2();
      await prepare(account);
      await asMigrator((client) => insertProfile(client, row(account.id)));
      await withAdmin(world, CENTRAL, async (client) => {
        const rows = await client.query<{ account_id: string }>(
          'select account_id::text as account_id from candidate_profile',
        );
        expect(rows.rows, label).toEqual([{ account_id: account.id }]);
        const changes = await client.query(
          "select operation, db_user from audit_change where table_name = 'candidate_profile'",
        );
        expect(changes.rows, label).toEqual([{ operation: 'INSERT', db_user: 'prb_migrator' }]);
      });
    };

    // (a) West Bengal with the 3 master codes and no name.
    await accepted('(a)', (u2) => validRow(u2));
    // (e) another state with the 2 names and no master code.
    await accepted('(e)', (u2) => validRow(u2, assam('perm')));
    // (l) the address of (a), and an address for communication in another state.
    await accepted('(l)', (u2) => validRow(u2, { comm_same_as_perm: false, ...assam('comm') }));

    const account = a2();
    await prepare(account);
    const u2 = account.id;
    const refused: [string, ProfileRow, string][] = [
      ['(b)', { ...NO_CODES, ...NAMES }, '23514'],
      ['(c)', { perm_district_name: 'Sample District' }, '23514'],
      ['(d)', { perm_police_station_name: 'Sample Town' }, '23514'],
      [
        '(f)',
        {
          ...assam('perm'),
          ...NAMES,
          perm_district_code: 'TD1',
          perm_subdivision_code: 'TS11',
          perm_police_station_code: 'TP111',
        },
        '23514',
      ],
      [
        '(g)',
        { ...assam('perm'), perm_district_name: null, perm_police_station_name: null },
        '23514',
      ],
      ['(h)', { ...assam('perm'), perm_district_name: '' }, '23514'],
      // (i) a state that is not in the list, with the 3 codes of (a): the check constraints run
      // before the foreign key.
      ['(i)', { perm_state_code: 'IN-ZZ' }, '23514'],
      ['(j)', { perm_state_code: null }, '23514'],
      ['(k)', { ...assam('perm'), perm_line: null }, '23514'],
      ['(m)', { comm_same_as_perm: true, comm_state_code: 'IN-WB' }, '23514'],
      // (n) the old form of the West Bengal code: (n1) with the 3 codes of (a); (n2) with the 3
      // codes null and the 2 names of (b).
      ['(n1)', { perm_state_code: 'WB' }, '23514'],
      ['(n2)', { perm_state_code: 'WB', ...NO_CODES, ...NAMES }, '23503'],
    ];
    for (const [label, change, code] of refused) {
      const before = await rowState(u2);
      const error = await refusal(
        asMigrator((client) => insertProfile(client, validRow(u2, change))),
      );
      expect(error.code, label).toBe(code);
      expect(String(error.constraint), label).toMatch(/^candidate_profile_(perm|comm)_/);
      expect(await rowState(u2), label).toEqual(before);
    }
    const constraintOf = async (change: ProfileRow): Promise<unknown> =>
      (await refusal(asMigrator((client) => insertProfile(client, validRow(u2, change)))))
        .constraint;
    expect(await constraintOf({ perm_state_code: 'WB' }), '(n1)').toBe(
      'candidate_profile_perm_other_state_check',
    );
    expect(await constraintOf({ perm_state_code: 'WB', ...NO_CODES, ...NAMES }), '(n2)').toBe(
      'candidate_profile_perm_state_fkey',
    );
    expect(await rowState(u2)).toMatchObject({ rows: [] });
  });

  it('TC-R1-12-101 (state code) the database refuses a state code that is not an ISO code', async () => {
    await prepare();
    const insertState = (code: string, nameEn: string, nameBn: string): Promise<pg.QueryResult> =>
      asMigrator((client) =>
        client.query(
          'insert into state (code, name_en, name_bn, active) values ($1, $2, $3, true)',
          [code, nameEn, nameBn],
        ),
      );
    // (i), (j), (k): not the form IN- and 2 capital letters or digits.
    for (const [label, code] of [
      ['(i)', 'WB'],
      ['(j)', 'IN-wb'],
      ['(k)', 'IN-WBX'],
    ] as const) {
      const before = await mastersState();
      expect(await refusal(insertState(code, 'West Bengal', 'পশ্চিমবঙ্গ')), label).toEqual({
        code: '23514',
        constraint: 'state_code_check',
      });
      expect(await mastersState(), label).toEqual(before);
    }
    // (l) an ISO code: 1 row and 1 audit_change row of prb_migrator.
    const audit = await lastChange();
    const result = await insertState('IN-TR', 'Tripura', 'ত্রিপুরা');
    expect(result.rowCount).toBe(1);
    const after = await lastChange();
    expect(after.count).toBe(audit.count + 1);
    expect(after.last).toMatchObject({
      table_name: 'state',
      operation: 'INSERT',
      db_user: 'prb_migrator',
    });
  });

  it('TC-R1-12-101 the commissionerate of a police station and the code checks', async () => {
    await prepare();
    const setCommissionerate = (code: string | null, station: string): Promise<pg.QueryResult> =>
      asMigrator((client) =>
        client.query('update police_station set commissionerate_code = $1 where code = $2', [
          code,
          station,
        ]),
      );
    const insertCommissionerate = (
      code: string,
      nameEn: string,
      nameBn: string,
    ): Promise<pg.QueryResult> =>
      asMigrator((client) =>
        client.query(
          'insert into commissionerate (code, name_en, name_bn, active) values ($1, $2, $3, true)',
          [code, nameEn, nameBn],
        ),
      );
    // A refused statement: the error, and no change of the masters and the audit counts.
    const refused = async (
      label: string,
      statement: () => Promise<unknown>,
      expected: { code: string; constraint: string },
    ): Promise<void> => {
      const before = await mastersState();
      expect(await refusal(statement()), label).toEqual(expected);
      expect(await mastersState(), label).toEqual(before);
    };
    // An accepted statement: 1 row and 1 new audit_change row of prb_migrator.
    const accepted = async (
      label: string,
      statement: () => Promise<pg.QueryResult>,
      change: Record<string, unknown>,
    ): Promise<void> => {
      const audit = await lastChange();
      expect((await statement()).rowCount, label).toBe(1);
      const after = await lastChange();
      expect(after.count, label).toBe(audit.count + 1);
      expect(after.last, label).toMatchObject({ db_user: 'prb_migrator', ...change });
    };

    // (a) a commissionerate that is not in the list.
    await refused('(a)', () => setCommissionerate('18', 'TP121'), {
      code: '23503',
      constraint: 'police_station_commissionerate_code_fkey',
    });
    // (b) a commissionerate of the list.
    await accepted('(b)', () => setCommissionerate('17', 'TP121'), {
      table_name: 'police_station',
      operation: 'UPDATE',
      new_row: expect.objectContaining({ code: 'TP121', commissionerate_code: '17' }) as unknown,
    });
    await setCommissionerate(null, 'TP121');
    // (c) no commissionerate.
    await accepted('(c)', () => setCommissionerate(null, 'TP111'), {
      table_name: 'police_station',
      operation: 'UPDATE',
    });
    await setCommissionerate('17', 'TP111');
    // (d), (e), (f) a code that is not 1 to 16 capital letters or digits.
    for (const [label, code] of [
      ['(d)', '1-7'],
      ['(e)', ''],
      ['(f)', '12345678901234567'],
    ] as const) {
      await refused(label, () => insertCommissionerate(code, 'Test Commissionerate', 'পরীক্ষা'), {
        code: '23514',
        constraint: 'commissionerate_code_check',
      });
    }
    // (g) an empty Bengali name.
    await refused('(g)', () => insertCommissionerate('20', 'Test Commissionerate Twenty', ''), {
      code: '23514',
      constraint: 'commissionerate_name_bn_check',
    });
    // (h) the row of (g) with a Bengali name.
    await accepted(
      '(h)',
      () => insertCommissionerate('20', 'Test Commissionerate Twenty', 'পরীক্ষা কমিশনারেট কুড়ি'),
      { table_name: 'commissionerate', operation: 'INSERT' },
    );
  });

  it('TC-R1-12-09 the database refuses a wrong master pair and a half Aadhaar', async () => {
    const account = a2();
    await prepare(account);
    const u2 = account.id;
    const refused = (row: ProfileRow): Promise<unknown> =>
      sqlState(asMigrator((client) => insertProfile(client, row)));

    // (a) a police station of another subdivision; (b) a subdivision of another district.
    expect(await refused(validRow(u2, { perm_police_station_code: 'TP121' })), '(a)').toBe('23503');
    expect(await refused(validRow(u2, { perm_district_code: 'TD2' })), '(b)').toBe('23503');
    // (c), (d) half an Aadhaar.
    expect(
      await refused(validRow(u2, { aadhaar_ciphertext: randomBytes(40), aadhaar_key_id: null })),
      '(c)',
    ).toBe('23514');
    expect(
      await refused(validRow(u2, { aadhaar_ciphertext: null, aadhaar_key_id: 'k1' })),
      '(d)',
    ).toBe('23514');
    // (e) a PIN code with the first digit 0; (f) a part of the permanent address.
    expect(await refused(validRow(u2, { perm_pin_code: '013303' })), '(e)').toBe('23514');
    expect(await refused(validRow(u2, { perm_district_code: null })), '(f)').toBe('23514');
    // (g) the same address, and a value of the address for communication.
    expect(await refused(validRow(u2, { comm_same_as_perm: true, comm_line: 'x' })), '(g)').toBe(
      '23514',
    );
    // (h) no account with the ID.
    expect(await refused(validRow(randomUUID())), '(h)').toBe('23503');
    // More of the same rules: no comm value when comm_same_as_perm is null; all 7 when false; the
    // pairs of the address for communication; a version of 0.
    expect(await refused(validRow(u2, { comm_same_as_perm: null, comm_line: 'x' }))).toBe('23514');
    expect(await refused(validRow(u2, { comm_same_as_perm: false }))).toBe('23514');
    expect(
      await refused(
        validRow(u2, { comm_same_as_perm: false, ...COMM_ADDR2, comm_pin_code: '041101' }),
      ),
    ).toBe('23514');
    expect(
      await refused(
        validRow(u2, {
          comm_same_as_perm: false,
          ...COMM_ADDR2,
          comm_police_station_code: 'TP111',
        }),
      ),
    ).toBe('23503');
    expect(
      await refused(
        validRow(u2, { comm_same_as_perm: false, ...COMM_ADDR2, comm_district_code: 'TD1' }),
      ),
    ).toBe('23503');
    expect(await refused(validRow(u2, { version: 0 }))).toBe('23514');
    expect(await rowState(u2)).toMatchObject({ rows: [] });

    // (i) a valid row: 1 row and 1 audit_change row of prb_migrator. The Aadhaar ciphertext is a
    // marker in the audit row (the redaction list of 0008).
    await asMigrator((client) =>
      insertProfile(
        client,
        validRow(u2, {
          comm_same_as_perm: false,
          ...COMM_ADDR2,
          aadhaar_ciphertext: randomBytes(40),
          aadhaar_key_id: 'k1',
        }),
      ),
    );
    await withAdmin(world, CENTRAL, async (client) => {
      const rows = await client.query<{ account_id: string }>(
        'select account_id::text as account_id from candidate_profile',
      );
      expect(rows.rows).toEqual([{ account_id: u2 }]);
      const changes = await client.query<{
        operation: string;
        db_user: string;
        row_key: unknown;
        aadhaar: unknown;
        key_id: unknown;
      }>(
        "select operation, db_user, row_key, new_row -> 'aadhaar_ciphertext' as aadhaar, new_row -> 'aadhaar_key_id' as key_id from audit_change where table_name = 'candidate_profile'",
      );
      expect(changes.rows).toEqual([
        {
          operation: 'INSERT',
          db_user: 'prb_migrator',
          row_key: { account_id: u2 },
          aadhaar: { redacted: true, changed: true },
          key_id: 'k1',
        },
      ]);
    });
  });
});
