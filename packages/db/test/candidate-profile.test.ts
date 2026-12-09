// R1-12 central migration 0008_candidate_profile: the master tables state, district, subdivision
// and police_station, and the table candidate_profile with the encrypted Aadhaar columns
// (TC-R1-12-07, TC-R1-12-08, TC-R1-12-09). packages/db has no API: the rows are made by SQL as
// prb_migrator with prb.actor_id dba-test and prb.reason test. The masters are the rows of M0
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

// The 7 columns of an address, after the prefix perm_ or comm_.
const ADDRESS = [
  'line',
  'district_code',
  'subdivision_code',
  'police_station_code',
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
    category: 'OBC-A',
    aadhaar_ciphertext: null,
    aadhaar_key_id: null,
    perm_line: '12/3 Station Road, Ushagram',
    perm_district_code: 'TD1',
    perm_subdivision_code: 'TS11',
    perm_police_station_code: 'TP111',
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
    'insert into candidate_profile (account_id, version, father_name, mother_name, gender, category, aadhaar_ciphertext, aadhaar_key_id, perm_line, perm_district_code, perm_subdivision_code, perm_police_station_code, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, comm_line, comm_district_code, comm_subdivision_code, comm_police_station_code, comm_post_office, comm_pin_code, comm_railway_station, education, languages) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)',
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
  ],
};

const PERM = (a: string): string =>
  ['line', 'district_code', 'subdivision_code', 'police_station_code']
    .concat(['post_office', 'pin_code', 'railway_station'])
    .map((name) => `${a}_${name}`)
    .join(', ');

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
  candidate_profile: [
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
      `CHECK (((comm_same_as_perm IS NOT NULL) OR (num_nonnulls(${PERM('comm')}) = 0)))`,
    ],
    [
      'candidate_profile_comm_other_check',
      `CHECK (((comm_same_as_perm IS NOT FALSE) OR (num_nonnulls(${PERM('comm')}) = 7)))`,
    ],
    ['candidate_profile_comm_pin_code_check', "CHECK ((comm_pin_code ~ '^[1-9][0-9]{5}$'::text))"],
    [
      'candidate_profile_comm_police_station_fkey',
      'FOREIGN KEY (comm_police_station_code, comm_subdivision_code) REFERENCES police_station(code, subdivision_code)',
    ],
    [
      'candidate_profile_comm_same_check',
      `CHECK (((comm_same_as_perm IS NOT TRUE) OR (num_nonnulls(${PERM('comm')}) = 0)))`,
    ],
    [
      'candidate_profile_comm_subdivision_fkey',
      'FOREIGN KEY (comm_subdivision_code, comm_district_code) REFERENCES subdivision(code, district_code)',
    ],
    ['candidate_profile_perm_check', `CHECK ((num_nonnulls(${PERM('perm')}) = ANY (ARRAY[0, 7])))`],
    ['candidate_profile_perm_pin_code_check', "CHECK ((perm_pin_code ~ '^[1-9][0-9]{5}$'::text))"],
    [
      'candidate_profile_perm_police_station_fkey',
      'FOREIGN KEY (perm_police_station_code, perm_subdivision_code) REFERENCES police_station(code, subdivision_code)',
    ],
    [
      'candidate_profile_perm_subdivision_fkey',
      'FOREIGN KEY (perm_subdivision_code, perm_district_code) REFERENCES subdivision(code, district_code)',
    ],
    ['candidate_profile_pkey', 'PRIMARY KEY (account_id)'],
    ['candidate_profile_version_check', 'CHECK ((version >= 1))'],
  ],
};

// The columns of the public schema whose name has "key": each is a name of a key, not a key.
// audit_change.row_key holds the primary key values of a changed row; audit_copy.object_key holds
// the name of a stored object; candidate_profile.aadhaar_key_id holds the ID of an Aadhaar key.
const KEY_NAMED_COLUMNS = [
  'audit_change.row_key',
  'audit_copy.object_key',
  'candidate_profile.aadhaar_key_id',
];

describe('R1-12 the central tables of the candidate profile', () => {
  it('TC-R1-12-07 the 4 tables have the columns, the keys, the checks and the audit triggers', async () => {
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
          'select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = $1::regclass order by conname collate "C"',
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
        expect(triggers.rows, table).toEqual([
          { name: 'audit_delete_guard', enabled: 'O', args: '' },
          { name: 'audit_row', enabled: 'O', args: key },
          { name: 'audit_truncate', enabled: 'O', args: '' },
        ]);
      }

      // The profile has no column of the account (owner decision 1) and no column for a key.
      const profile = (COLUMNS.candidate_profile ?? []).map(([name]) => name);
      for (const name of ['name', 'date_of_birth', 'mobile', 'email']) {
        expect(profile).not.toContain(name);
      }
      // The district, the subdivision and the police station of each address: 3 text columns.
      const codes = (COLUMNS.candidate_profile ?? []).filter(([name]) =>
        /^(perm|comm)_(district|subdivision|police_station)_code$/.test(name),
      );
      expect(codes.map(([name, type]) => [name, type])).toEqual([
        ['perm_district_code', 'text'],
        ['perm_subdivision_code', 'text'],
        ['perm_police_station_code', 'text'],
        ['comm_district_code', 'text'],
        ['comm_subdivision_code', 'text'],
        ['comm_police_station_code', 'text'],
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
      expect(names.filter((n) => /secret/.test(n))).toEqual([]);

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
