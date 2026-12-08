// R1-06 central migration 0007: the table candidate_account, the sequence of the registration
// numbers, the function candidate_has_mobile(text) and the login prb_otp_dir of the recipient
// directory of apps/otp. @prb/db cannot use withAudit (plan change P2): "in withAudit" of the test
// cases is inCandidateActor here.
import { randomBytes, randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { testPassword } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIT_REDACTED_COLUMNS,
  auditTriggerProblems,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';
import { bootstrapRoles, migrateCentral } from '../src/index.js';
import { inCandidateActor, withTestActor } from './support/actor.js';
import { historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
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
const OTP_DIR = { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// A random text of the Argon2id form (PHC text). No password verifies it.
function fakeHash(): string {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`;
}

interface Account {
  id: string;
  registration_no: string;
  name: string;
  date_of_birth: string;
  mobile: string;
  email: string;
  password_hash: string;
}

// A1 of the test-case file (the ID is a UUID: the column is uuid).
function a1(change: Partial<Account> = {}): Account {
  return {
    id: randomUUID(),
    registration_no: 'WBPRB26R0000001',
    name: 'ANANYA MONDAL',
    date_of_birth: '2003-08-14',
    mobile: '9876500001',
    email: 'ananya@example.test',
    password_hash: fakeHash(),
    ...change,
  };
}

// Inserts the row with a plain client (the caller gives the actor).
function insertWith(client: pg.Client, a: Account): Promise<unknown> {
  return client.query(
    'insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, now(), now(), now())',
    [a.id, a.registration_no, a.name, a.date_of_birth, a.mobile, a.email, a.password_hash],
  );
}

function insertIn(trx: Transaction<unknown>, a: Account): Promise<unknown> {
  return sql`insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values (${a.id}, ${a.registration_no}, ${a.name}, ${a.date_of_birth}, ${a.mobile}, ${a.email}, ${a.password_hash}, now(), now(), now())`.execute(
    trx,
  );
}

function open(url: string): Kysely<unknown> {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  pool.on('error', () => undefined);
  return new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
}

function adminUrl(database: string): string {
  const url = new URL(world.adminUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

// The SQLSTATE and all text of a rejected statement (the message and each field of the error).
async function failure(promise: Promise<unknown>): Promise<{ code: unknown; text: string }> {
  const error = await rejection(promise);
  const message = error instanceof Error ? error.message : '';
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '?';
  return { code, text: `${message} ${JSON.stringify(error)}` };
}

// The rows of candidate_account (id only), read as the superuser.
async function accountIds(): Promise<string[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ id: string }>(
      'select id::text as id from candidate_account order by id',
    );
    return result.rows.map((r) => r.id);
  });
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
const COLUMNS: [string, string, boolean][] = [
  ['id', 'uuid', false],
  ['registration_no', 'text', false],
  ['name', 'text', false],
  ['date_of_birth', 'date', false],
  ['mobile', 'text', false],
  ['email', 'text', false],
  ['password_hash', 'text', false],
  ['password_changed_at', 'timestamp with time zone', false],
  ['created_at', 'timestamp with time zone', false],
  ['updated_at', 'timestamp with time zone', false],
];

const CONSTRAINTS: [string, string][] = [
  ['candidate_account_email_check', 'CHECK ((email = lower(email)))'],
  ['candidate_account_email_key', 'UNIQUE (email)'],
  ['candidate_account_mobile_check', "CHECK ((mobile ~ '^[6-9][0-9]{9}$'::text))"],
  ['candidate_account_mobile_key', 'UNIQUE (mobile)'],
  ['candidate_account_password_hash_check', "CHECK ((password_hash ~~ '$argon2id$%'::text))"],
  ['candidate_account_pkey', 'PRIMARY KEY (id)'],
  [
    'candidate_account_registration_no_check',
    "CHECK ((registration_no ~ '^WBPRB[0-9]{2}R[0-9]{7}$'::text))",
  ],
  ['candidate_account_registration_no_key', 'UNIQUE (registration_no)'],
];

describe('R1-06 the central table candidate_account', () => {
  it('TC-R1-06-05 the migration makes the table, the keys, the checks, the sequence and the triggers', async () => {
    // A new central database with the files up to 0005, then all files.
    await world.stateR();
    const upTo0005 = await testFolder('central', {}, undefined, {
      only: [
        '0001_platform',
        '0002_audit_log',
        '0003_outbox_summary',
        '0004_notification_log',
        '0005_audit_delete_guard',
      ],
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: upTo0005 });
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({
      applied: [
        '0006_audit_anchor',
        '0006_audit_redaction',
        '0007_candidate_account',
        STAFF_ACCOUNT_MIGRATION,
      ],
    });

    await withAdmin(world, CENTRAL, async (client) => {
      expect((await historyOf(client)).map((r) => r.name)).toContain('0007_candidate_account');

      const columns = await client.query<{ column_name: string; type: string; nullable: boolean }>(
        "select column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = 'candidate_account' order by ordinal_position",
      );
      expect(columns.rows.map((r) => [r.column_name, r.type, r.nullable])).toEqual(COLUMNS);
      for (const row of columns.rows) expect(row.column_name).not.toMatch(/^aadhaar/);

      const constraints = await client.query<{ name: string; definition: string }>(
        'select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = \'public.candidate_account\'::regclass order by conname collate "C"',
      );
      expect(constraints.rows.map((r) => [r.name, r.definition])).toEqual(CONSTRAINTS);

      const sequence = await client.query(
        "select sequenceowner as owner, data_type::text as type, start_value::text as start, min_value::text as min, max_value::text as max, increment_by::text as increment, cycle from pg_sequences where schemaname = 'public' and sequencename = 'candidate_registration_no_seq'",
      );
      expect(sequence.rows).toEqual([
        {
          owner: 'prb_owner',
          type: 'bigint',
          start: '1',
          min: '1',
          max: '9999999',
          increment: '1',
          cycle: false,
        },
      ]);
      const owner = await client.query(
        "select pg_get_userbyid(relowner) as owner from pg_class where oid = 'public.candidate_account'::regclass",
      );
      expect(owner.rows).toEqual([{ owner: 'prb_owner' }]);

      // The triggers that are not internal: name, enabled, arguments (each ends with a 0 byte).
      const triggers = await client.query<{ name: string; enabled: string; args: string }>(
        "select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, 'escape') as args from pg_trigger t where t.tgrelid = 'public.candidate_account'::regclass and not t.tgisinternal order by t.tgname collate \"C\"",
      );
      expect(triggers.rows).toEqual([
        { name: 'audit_delete_guard', enabled: 'O', args: '' },
        { name: 'audit_row', enabled: 'O', args: 'id\\000' },
        { name: 'audit_truncate', enabled: 'O', args: '' },
      ]);

      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });
    const admin = open(adminUrl(CENTRAL));
    try {
      expect(await auditTriggerProblems(admin)).toEqual([]);
    } finally {
      await admin.destroy();
    }

    // As prb_app with the actor: the checks and the unique key of the e-mail address.
    const app = open(world.appUrl);
    try {
      const refused = (a: Account): Promise<{ code: unknown; text: string }> =>
        failure(inCandidateActor(app, (trx) => insertIn(trx, a)));
      expect((await refused(a1({ mobile: '98765' }))).code, '(a)').toBe('23514');
      expect((await refused(a1({ password_hash: 'plain-text' }))).code, '(b)').toBe('23514');
      expect((await refused(a1({ email: 'Ananya@example.test' }))).code, '(c)').toBe('23514');

      const first = a1({ email: 'same@example.test' });
      await inCandidateActor(app, (trx) => insertIn(trx, first));
      const second = a1({
        registration_no: 'WBPRB26R0000002',
        mobile: '9876500002',
        email: 'same@example.test',
      });
      expect((await refused(second)).code, '(d)').toBe('23505');
      expect(await accountIds()).toEqual([first.id]);
    } finally {
      await app.destroy();
    }
  });

  it('TC-R1-06-05 (redaction columns exist) each pair of the redaction list is a column of the central schema', async () => {
    await world.stateC();
    expect(AUDIT_REDACTED_COLUMNS.length).toBeGreaterThan(0);
    await withAdmin(world, CENTRAL, async (client) => {
      for (const [table, column] of AUDIT_REDACTED_COLUMNS) {
        const found = await client.query(
          "select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2",
          [table, column],
        );
        expect(found.rows, `${table}.${column}`).toHaveLength(1);
      }
    });
  });

  it('TC-R1-06-06 the logins have only the rights that they need', async () => {
    await world.stateC();
    await ensureSqlUser();
    const account = a1();
    // A1, seeded by the migration login.
    await withLogin(world, MIGRATOR, CENTRAL, (client) =>
      withTestActor(client, () => insertWith(client, account)),
    );
    expect(await accountIds()).toEqual([account.id]);

    await withAdmin(world, CENTRAL, async (client) => {
      const rights = await client.query<{ privilege: string; ok: boolean }>(
        "select p as privilege, has_table_privilege('prb_app', 'public.candidate_account', p) as ok from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p",
      );
      expect(rights.rows.map((r) => [r.privilege, r.ok])).toEqual([
        ['SELECT', true],
        ['INSERT', true],
        ['UPDATE', false],
        ['DELETE', false],
        ['TRUNCATE', false],
        ['REFERENCES', false],
        ['TRIGGER', false],
      ]);
      // UPDATE only on the columns that the store changes.
      const columns = await client.query<{ name: string; ok: boolean }>(
        "select attname::text as name, has_column_privilege('prb_app', 'public.candidate_account', attname, 'UPDATE') as ok from pg_attribute where attrelid = 'public.candidate_account'::regclass and attnum > 0 and not attisdropped order by attnum",
      );
      expect(
        columns.rows.filter((r) => r.ok).map((r) => r.name),
        'UPDATE columns',
      ).toEqual(['mobile', 'email', 'password_hash', 'password_changed_at', 'updated_at']);
      const sequence = await client.query<{ privilege: string; ok: boolean }>(
        "select p as privilege, has_sequence_privilege('prb_app', 'public.candidate_registration_no_seq', p) as ok from unnest(array['USAGE', 'SELECT', 'UPDATE']) as p",
      );
      expect(sequence.rows.map((r) => [r.privilege, r.ok])).toEqual([
        ['USAGE', true],
        ['SELECT', false],
        ['UPDATE', false],
      ]);
    });

    const texts: string[] = [];
    const app = open(world.appUrl);
    try {
      // (a) DELETE as prb_app with the actor.
      const del = await failure(
        inCandidateActor(app, (trx) =>
          sql`delete from candidate_account where id = ${account.id}`.execute(trx),
        ),
      );
      expect(del.code, '(a)').toBe('42501');
      texts.push(del.text);
      expect(await accountIds(), '(a)').toEqual([account.id]);

      // (b) TRUNCATE as prb_app.
      const truncate = await failure(sql`truncate candidate_account`.execute(app));
      expect(truncate.code, '(b)').toBe('42501');
      texts.push(truncate.text);
      expect(await accountIds(), '(b)').toEqual([account.id]);

      // (b2) UPDATE of a column that the store never changes (name) as prb_app.
      const rename = await failure(
        inCandidateActor(app, (trx) =>
          sql`update candidate_account set name = ${'RENAMED'} where id = ${account.id}`.execute(
            trx,
          ),
        ),
      );
      expect(rename.code, '(b2)').toBe('42501');
      texts.push(rename.text);
    } finally {
      await app.destroy();
    }

    // (c) A member of prb_read: no password_hash; the other columns.
    await withLogin(world, SQL_USER_1, CENTRAL, async (client) => {
      const hash = await failure(client.query('select password_hash from candidate_account'));
      expect(hash.code, '(c)').toBe('42501');
      texts.push(hash.text);
      const all = await failure(client.query('select * from candidate_account'));
      expect(all.code, '(c) select *').toBe('42501');
      texts.push(all.text);
      const rows = await client.query('select registration_no, name, email from candidate_account');
      expect(rows.rows, '(c)').toEqual([
        { registration_no: 'WBPRB26R0000001', name: 'ANANYA MONDAL', email: 'ananya@example.test' },
      ]);
    });
    expect(await accountIds(), '(c)').toEqual([account.id]);

    // (d) prb_migrator with the role 'system' and no reason.
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      await client.query('begin');
      try {
        await client.query("select set_config('prb.actor_role', 'system', true)");
        const guard = await failure(
          client.query('delete from candidate_account where id = $1', [account.id]),
        );
        expect(guard.code, '(d)').toBe('42501');
        expect(guard.text, '(d)').toContain('audit_delete_context_missing');
        texts.push(guard.text);
      } finally {
        await client.query('rollback');
      }
    });
    expect(await accountIds(), '(d)').toEqual([account.id]);

    for (const text of texts) {
      for (const value of ['9876500001', 'ananya@example.test', 'ANANYA', account.password_hash]) {
        expect(text).not.toContain(value);
      }
    }
  });

  it('TC-R1-06-06 (directory login) prb_otp_dir can only execute candidate_has_mobile', async () => {
    await world.stateC();
    const account = a1();
    await withLogin(world, MIGRATOR, CENTRAL, (client) =>
      withTestActor(client, () => insertWith(client, account)),
    );

    await withAdmin(world, CENTRAL, async (client) => {
      const role = await client.query(
        "select rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls from pg_roles where rolname = 'prb_otp_dir'",
      );
      expect(role.rows).toEqual([
        {
          rolcanlogin: true,
          rolsuper: false,
          rolcreatedb: false,
          rolcreaterole: false,
          rolreplication: false,
          rolbypassrls: false,
        },
      ]);

      const tables = await client.query<{ name: string; privilege: string; ok: boolean }>(
        "select c.relname::text as name, p as privilege, has_table_privilege('prb_otp_dir', c.oid, p) as ok from pg_class c cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as p where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1, 2",
      );
      expect(tables.rows.map((r) => r.name)).toContain('candidate_account');
      expect(tables.rows.filter((r) => r.ok)).toEqual([]);

      const sequences = await client.query<{ name: string; privilege: string; ok: boolean }>(
        "select c.relname::text as name, p as privilege, has_sequence_privilege('prb_otp_dir', c.oid, p) as ok from pg_class c cross join unnest(array['USAGE', 'SELECT', 'UPDATE']) as p where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' order by 1, 2",
      );
      expect(sequences.rows.map((r) => r.name)).toContain('candidate_registration_no_seq');
      expect(sequences.rows.filter((r) => r.ok)).toEqual([]);

      const functions = await client.query<{ signature: string; ok: boolean }>(
        "select p.oid::regprocedure::text as signature, has_function_privilege('prb_otp_dir', p.oid, 'EXECUTE') as ok from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1",
      );
      expect(functions.rows.length).toBeGreaterThan(1);
      expect(functions.rows.filter((r) => r.ok)).toEqual([
        { signature: 'candidate_has_mobile(text)', ok: true },
      ]);

      const definition = await client.query(
        "select p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) as owner, p.provolatile::text as volatile, pg_get_function_result(p.oid) as result from pg_proc p where p.oid = 'public.candidate_has_mobile(text)'::regprocedure",
      );
      expect(definition.rows).toEqual([
        {
          prosecdef: true,
          proconfig: ['search_path=pg_catalog, pg_temp'],
          owner: 'prb_owner',
          volatile: 's',
          result: 'boolean',
        },
      ]);
    });

    // The login works: it executes the function, and it cannot read the table.
    await withLogin(world, OTP_DIR, CENTRAL, async (client) => {
      const yes = await client.query('select candidate_has_mobile($1) as found', ['9876500001']);
      expect(yes.rows).toEqual([{ found: true }]);
      const no = await client.query('select candidate_has_mobile($1) as found', ['9876500003']);
      expect(no.rows).toEqual([{ found: false }]);
      const read = await failure(client.query('select mobile from candidate_account'));
      expect(read.code).toBe('42501');
    });

    // A second bootstrap with a new password changes the password of prb_otp_dir.
    const newPassword = testPassword('otpdir-new');
    await bootstrapRoles(world.adminUrl, {
      PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_OTP_DIR_PASSWORD: newPassword,
    });
    await withLogin(world, { user: 'prb_otp_dir', password: newPassword }, CENTRAL, async (c) => {
      expect((await c.query('select current_user as u')).rows).toEqual([{ u: 'prb_otp_dir' }]);
    });
    await expect(world.as(OTP_DIR.user, OTP_DIR.password, CENTRAL)).rejects.toMatchObject({
      code: '28P01',
    });
    // The other logins keep their passwords.
    await withLogin(world, APP, CENTRAL, async (c) => {
      expect((await c.query('select current_user as u')).rows).toEqual([{ u: 'prb_app' }]);
    });
    // Restore the password of the world.
    await world.stateR();
  });
});
