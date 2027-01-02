// R1-06 central migration 0007: the table candidate_account, the sequence of the registration
// numbers, the function candidate_has_mobile(text) and the login prb_otp_dir of the recipient
// directory of apps/otp. @prb/db cannot use withAudit (plan change P2): "in withAudit" of the test
// cases is inCandidateActor here.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { testPassword } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIT_REDACTED_COLUMNS,
  auditTriggerProblems,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';
import { bootstrapRoles, migrateCentral } from '../src/index.js';
import { a1, insertIn, insertWith, type Account } from './support/accounts.js';
import { inCandidateActor, withTestActor } from './support/actor.js';
import { historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { createLogin } from './support/sql.js';
import {
  APP_PASSWORD,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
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
  // R1-116 (0036_candidate_staff_lock).
  ['staff_locked_at', 'timestamp with time zone', true],
  ['staff_locked_by', 'uuid', true],
  ['staff_lock_reason', 'text', true],
  ['staff_access_ended_at', 'timestamp with time zone', true],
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
  [
    'candidate_account_staff_lock_check',
    'CHECK ((((staff_locked_at IS NULL) = (staff_locked_by IS NULL)) AND ((staff_locked_at IS NULL) = (staff_lock_reason IS NULL)) AND ((char_length(staff_lock_reason) >= 1) AND (char_length(staff_lock_reason) <= 1000)) AND ((staff_locked_at IS NULL) OR (staff_access_ended_at IS NOT NULL))))',
  ],
  [
    'candidate_account_staff_locked_by_fkey',
    'FOREIGN KEY (staff_locked_by) REFERENCES staff_account(id)',
  ],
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
        '0008_candidate_profile',
        '0008_drive_config_version',
        STAFF_ACCOUNT_MIGRATION,
        '0010_duplicate_check',
        '0011_candidate_unlink',
        '0012_drive_config_publish',
        '0013_audit_read_index',
        '0017_summary_draft',
        '0019_candidate_link_reason',
        '0023_drive_config_withdraw',
        '0024_profile_legacy_fields',
        '0025_hold_check_work',
        '0026_summary_application_no_index',
        '0029_audit_anchor_run',
        '0030_profile_residence_state',
        '0031_contact_request',
        '0032_admin_login',
        '0033_notification_text',
        '0034_master_manage',
        '0035_staff_disabled_requests',
        '0036_candidate_staff_lock',
        '0037_drive_config_draft',
        '0038_drive_config_record',
        '0039_summary_edit_count',
        '0040_drive_official_pdf',
        '0041_profile_obc_community',
        '0042_account_identity_change',
        '0044_recheck_run',
        '0045_read_role_summary',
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
        "select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'public.candidate_account'::regclass and contype <> 'n' order by conname collate \"C\"",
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
        // R1-116 (0036_candidate_staff_lock): the rules of the staff lock.
        { name: 'candidate_staff_lock_guard', enabled: 'O', args: '' },
        // R1-105 (0031_contact_request): a change of the contact values ends the open request.
        { name: 'contact_request_account_changed', enabled: 'O', args: '' },
        // R1-152.
        { name: 'duplicate_check_enqueue_identity', enabled: 'O', args: '' },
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
        // R1-116: INSERT only on the columns of the registration (below).
        ['INSERT', false],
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
      ).toEqual([
        // R1-152: until the first submitted application.
        'name',
        'date_of_birth',
        'mobile',
        'email',
        'password_hash',
        'password_changed_at',
        'updated_at',
      ]);
      const inserts = await client.query<{ name: string }>(
        "select attname::text as name from pg_attribute where attrelid = 'public.candidate_account'::regclass and attnum > 0 and not attisdropped and has_column_privilege('prb_app', 'public.candidate_account', attname, 'INSERT') order by attnum",
      );
      expect(
        inserts.rows.map((r) => r.name),
        'INSERT columns',
      ).toEqual(COLUMNS.map(([name]) => name).filter((name) => !name.startsWith('staff_')));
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

      // (b2) UPDATE of a column that the store never changes (registration_no; until R1-152 this was
      // the name) as prb_app.
      const rename = await failure(
        inCandidateActor(app, (trx) =>
          sql`update candidate_account set registration_no = ${'WBPRB26R0000099'} where id = ${account.id}`.execute(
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
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: newPassword,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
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
