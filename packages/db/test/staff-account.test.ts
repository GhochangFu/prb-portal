// R1-07 central migration STAFF_ACCOUNT_MIGRATION: the tables staff_account,
// staff_permission_grant and staff_recovery_code, their rights, and audit_record_change() with the
// redaction list of the staff step. @prb/db cannot use withAudit (plan change P2 of R1-06): "in
// withAudit" of the test cases is inCandidateActor here (only the audit context matters).
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_LOGIN_DRIVE_MIGRATION,
  ADMIN_LOGIN_MIGRATION,
  auditRecordChangeSource,
  auditTriggerProblems,
  REDACTION_LISTS,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';
import { MigrationError } from '../src/errors.js';
import { migrateCentral } from '../src/index.js';
import { inCandidateActor, withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { createLogin } from './support/sql.js';
import { MIGRATOR_PASSWORD, SQL_USER_1, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const TABLES = ['staff_account', 'staff_permission_grant', 'staff_recovery_code'];
const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));

// The function text of the list of a migration file.
function sourceOf(migration: string): string {
  const list = REDACTION_LISTS.find((l) => l.migration === migration);
  return auditRecordChangeSource(list?.columns, list?.logins);
}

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

// A random text in the place of an encrypted TOTP secret (made at run time).
function fakeSecret(): string {
  return `v1.${randomBytes(48).toString('base64url')}`;
}

interface Staff {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  password_hash: string;
  totp_secret_enc: string | null;
}

function staff(change: Partial<Staff> = {}): Staff {
  return {
    id: randomUUID(),
    email: 'sa1@prb.example.test',
    name: 'Staff One',
    role: 'super_admin',
    status: 'active',
    password_hash: fakeHash(),
    totp_secret_enc: null,
    ...change,
  };
}

function insertIn(trx: Transaction<unknown>, s: Staff): Promise<unknown> {
  return sql`insert into staff_account (id, email, name, role, status, password_hash, password_must_change, totp_secret_enc, totp_enabled_at, created_at, updated_at) values (${s.id}, ${s.email}, ${s.name}, ${s.role}, ${s.status}, ${s.password_hash}, ${false}, ${s.totp_secret_enc}, null, now(), now())`.execute(
    trx,
  );
}

function insertWith(client: pg.Client, s: Staff): Promise<unknown> {
  return client.query(
    'insert into staff_account (id, email, name, role, status, password_hash, password_must_change, totp_secret_enc, totp_enabled_at, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, false, $7, null, now(), now())',
    [s.id, s.email, s.name, s.role, s.status, s.password_hash, s.totp_secret_enc],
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

// The real central files without the staff file (names without .sql).
async function filesBeforeStaff(): Promise<string[]> {
  return (await readdir(CENTRAL_DIR))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.slice(0, -'.sql'.length))
    .filter((name) => name < STAFF_ACCOUNT_MIGRATION)
    .sort();
}

// sql_user_1 (member of prb_read) with CONNECT on prb_central. The role is server-wide.
async function ensureSqlUser(): Promise<void> {
  await withAdmin(world, 'postgres', async (admin) => {
    const found = await admin.query("select 1 from pg_roles where rolname = 'sql_user_1'");
    if (found.rows.length === 0) await createLogin(admin, SQL_USER_1, 'prb_read');
    await admin.query('grant connect on database prb_central to sql_user_1');
  });
}

// The body of audit_record_change() of the database.
async function functionSource(database: string): Promise<string> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ prosrc: string }>(
      "select prosrc from pg_proc where oid = 'public.audit_record_change()'::regprocedure",
    );
    return r.rows[0]?.prosrc ?? '';
  });
}

// The pairs of the redaction list in a function body.
function pairsOf(body: string): string[] {
  const list = /\(values (.*?)\) as r\(table_name, column_name\)/s.exec(body)?.[1] ?? '';
  return [...list.matchAll(/\('([a-z_]+)', '([a-z_]+)'\)/g)].map((m) => `${m[1]}.${m[2]}`);
}

function oneSpace(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').trim();
}

// The ids of the rows of the 3 staff tables, read as the superuser.
async function staffRows(): Promise<Record<string, string[]>> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ name: string; ids: string[] }>(
      "select 'staff_account' as name, array(select id::text from staff_account order by id) as ids union all select 'staff_permission_grant', array(select id::text from staff_permission_grant order by id) union all select 'staff_recovery_code', array(select id::text from staff_recovery_code order by id)",
    );
    return Object.fromEntries(result.rows.map((r) => [r.name, r.ids]));
  });
}

// column, type, null allowed (in the order of the table)
const COLUMNS: Record<string, [string, string, boolean][]> = {
  staff_account: [
    ['id', 'uuid', false],
    ['email', 'text', false],
    ['name', 'text', false],
    ['role', 'text', false],
    ['status', 'text', false],
    ['password_hash', 'text', false],
    ['password_must_change', 'boolean', false],
    ['first_password_expires_at', 'timestamp with time zone', true],
    ['totp_secret_enc', 'text', true],
    ['totp_enabled_at', 'timestamp with time zone', true],
    ['created_at', 'timestamp with time zone', false],
    ['updated_at', 'timestamp with time zone', false],
  ],
  staff_permission_grant: [
    ['id', 'uuid', false],
    ['account_id', 'uuid', false],
    ['code', 'text', false],
    // R1-08 (0010_duplicate_check): a grant of duplicate.check has no drive.
    ['drive_code', 'text', true],
    ['board_code', 'text', true],
    ['venue_code', 'text', true],
    ['granted_at', 'timestamp with time zone', false],
    ['revoked_at', 'timestamp with time zone', true],
  ],
  staff_recovery_code: [
    ['id', 'uuid', false],
    ['account_id', 'uuid', false],
    ['code_hash', 'text', false],
    ['created_at', 'timestamp with time zone', false],
    ['used_at', 'timestamp with time zone', true],
  ],
};

describe('R1-07 the central staff tables', () => {
  it('TC-R1-07-06 the migration makes the 3 tables, the checks, the keys and the triggers', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, { only: await filesBeforeStaff() });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });
    // R1-08: the duplicate file sorts after the staff file. R1-50 and R1-29: the unlink file and the
    // publish file sort after it.
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({
      applied: [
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
      expect((await historyOf(client)).map((r) => r.name)).toContain(STAFF_ACCOUNT_MIGRATION);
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

        // The triggers that are not internal: name, enabled, arguments (each ends with a 0 byte).
        const triggers = await client.query<{ name: string; enabled: string; args: string }>(
          'select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, \'escape\') as args from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal order by t.tgname collate "C"',
          [`public.${table}`],
        );
        expect(triggers.rows, table).toEqual([
          { name: 'audit_delete_guard', enabled: 'O', args: '' },
          { name: 'audit_row', enabled: 'O', args: 'id\\000' },
          { name: 'audit_truncate', enabled: 'O', args: '' },
          // R1-115 (0035): a disable ends the open contact change requests of the account.
          ...(table === 'staff_account'
            ? [{ name: 'contact_request_staff_disabled', enabled: 'O', args: '' }]
            : []),
        ]);
      }
      const keys = await client.query<{ name: string }>(
        "select indexrelid::regclass::text as name from pg_index where indrelid = any(array['public.staff_account', 'public.staff_permission_grant']::regclass[]) and indisunique and not indisprimary order by 1",
      );
      expect(keys.rows.map((r) => r.name)).toEqual([
        'staff_account_email_key',
        'staff_permission_grant_active_key',
        // R1-08 (0010_duplicate_check): 1 active grant with no drive for each account and code.
        'staff_permission_grant_all_key',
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
      const refused = (s: Staff): Promise<{ code: unknown; text: string }> =>
        failure(inCandidateActor(app, (trx) => insertIn(trx, s)));
      expect((await refused(staff({ role: 'candidate' }))).code, '(a)').toBe('23514');
      expect((await refused(staff({ status: 'locked' }))).code, '(b)').toBe('23514');
      expect((await refused(staff({ password_hash: 'plain-text' }))).code, '(c)').toBe('23514');
      // A first password always has an end, and an own password has none.
      const firstPassword = (mustChange: boolean, expiresAt: string | null) =>
        failure(
          inCandidateActor(app, (trx) =>
            sql`insert into staff_account (id, email, name, role, status, password_hash, password_must_change, first_password_expires_at, created_at, updated_at) values (${randomUUID()}, 'fp@prb.example.test', 'Staff One', 'prb_user', 'active', ${fakeHash()}, ${mustChange}, ${expiresAt}, now(), now())`.execute(
              trx,
            ),
          ),
        );
      expect((await firstPassword(true, null)).code, '(e)').toBe('23514');
      expect((await firstPassword(false, '2026-12-11T10:00:00Z')).code, '(f)').toBe('23514');

      const first = staff({ email: 'sa1@prb.example.test' });
      await inCandidateActor(app, (trx) => insertIn(trx, first));
      expect((await refused(staff({ email: 'SA1@prb.example.test' }))).code, '(d)').toBe('23505');
      expect((await staffRows()).staff_account).toEqual([first.id]);
    } finally {
      await app.destroy();
    }
  });

  it('TC-R1-07-06 (drive) a drive database keeps the columns of 0006 and has 0 problems', async () => {
    await world.drives('drive_a');
    for (const database of [CENTRAL, driveDb('drive_a')]) {
      const db = open(adminUrl(database));
      try {
        expect(await auditTriggerProblems(db), database).toEqual([]);
      } finally {
        await db.destroy();
      }
    }
    const central = await functionSource(CENTRAL);
    const drive = await functionSource(driveDb('drive_a'));
    expect(pairsOf(central)).toEqual([
      'candidate_account.password_hash',
      'candidate_profile.aadhaar_ciphertext',
      'staff_account.password_hash',
      'staff_account.totp_secret_enc',
      'staff_recovery_code.code_hash',
      // R1-105 (0031_contact_request): the contact values and the proof reference.
      'contact_request.old_mobile',
      'contact_request.old_email',
      'contact_request.new_mobile',
      'contact_request.new_email',
      'contact_request.proof_reference',
    ]);
    expect(pairsOf(drive)).toEqual(['candidate_account.password_hash']);
    expect(oneSpace(central)).toBe(oneSpace(sourceOf(ADMIN_LOGIN_MIGRATION)));
    expect(oneSpace(drive)).toBe(oneSpace(sourceOf(ADMIN_LOGIN_DRIVE_MIGRATION)));
  });

  it('TC-R1-07-06 (runner) a file that puts the 0006 function back in the central database fails', async () => {
    await world.stateR();
    const old = `create or replace function audit_record_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
  set extra_float_digits = 1
as $$${auditRecordChangeSource(REDACTION_LISTS[0]?.columns, REDACTION_LISTS[0]?.logins)}$$;`;
    const dir = await testFolder('central', { '9401_test_old_redaction': old });
    const error = await rejection(migrateCentral({ url: world.migratorUrl, migrationsDir: dir }));
    expect(error).toBeInstanceOf(MigrationError);
    expect(error).toMatchObject({
      code: 'audit_trigger_disabled',
      migration: '9401_test_old_redaction',
    });
    expect((error as MigrationError).detail).toContain(
      'audit_record_change: redaction_list_changed',
    );
  });

  it('TC-R1-07-07 prb_app cannot delete or truncate, and prb_read cannot read the secret columns', async () => {
    await world.drives('drive_a');
    await ensureSqlUser();
    const sa1 = staff({ totp_secret_enc: fakeSecret() });
    const pu1 = staff({ email: 'pu1@prb.example.test', name: 'Prb User One', role: 'prb_user' });
    const grant = randomUUID();
    const code = randomUUID();
    const codeHash = randomBytes(32).toString('hex');
    await withLogin(world, MIGRATOR, CENTRAL, (client) =>
      withTestActor(client, async () => {
        await insertWith(client, sa1);
        await insertWith(client, pu1);
        await client.query(
          "insert into staff_permission_grant (id, account_id, code, drive_code, granted_at) values ($1, $2, 'candidate.read', 'drive_a', now())",
          [grant, pu1.id],
        );
        await client.query(
          'insert into staff_recovery_code (id, account_id, code_hash, created_at) values ($1, $2, $3, now())',
          [code, sa1.id, codeHash],
        );
      }),
    );
    const expected = {
      staff_account: [sa1.id, pu1.id].sort(),
      staff_permission_grant: [grant],
      staff_recovery_code: [code],
    };
    expect(await staffRows()).toEqual(expected);

    const texts: string[] = [];
    const app = open(world.appUrl);
    try {
      // (a) DELETE as prb_app with the actor.
      const account = await failure(
        inCandidateActor(app, (trx) =>
          sql`delete from staff_account where id = ${pu1.id}`.execute(trx),
        ),
      );
      expect(account.code, '(a) staff_account').toBe('42501');
      texts.push(account.text);
      const grants = await failure(
        inCandidateActor(app, (trx) => sql`delete from staff_permission_grant`.execute(trx)),
      );
      expect(grants.code, '(a) staff_permission_grant').toBe('42501');
      texts.push(grants.text);
      expect(await staffRows(), '(a)').toEqual(expected);

      // (b) TRUNCATE as prb_app.
      const truncate = await failure(sql`truncate staff_account`.execute(app));
      expect(truncate.code, '(b)').toBe('42501');
      texts.push(truncate.text);
      expect(await staffRows(), '(b)').toEqual(expected);
    } finally {
      await app.destroy();
    }

    // (c) A member of prb_read: no secret column; the other columns.
    await withLogin(world, SQL_USER_1, CENTRAL, async (client) => {
      const refused = [
        await failure(client.query('select password_hash from staff_account')),
        await failure(client.query('select totp_secret_enc from staff_account')),
        await failure(client.query('select code_hash from staff_recovery_code')),
      ];
      expect(refused.map((r) => r.code)).toEqual(['42501', '42501', '42501']);
      texts.push(...refused.map((r) => r.text));
      const rows = await client.query(
        'select email, role, status, password_must_change, first_password_expires_at from staff_account',
      );
      expect(rows.rows).toHaveLength(2);
    });
    expect(await staffRows(), '(c)').toEqual(expected);

    for (const text of texts) {
      for (const value of [
        sa1.email,
        pu1.email,
        sa1.password_hash,
        pu1.password_hash,
        sa1.totp_secret_enc ?? '',
        codeHash,
      ]) {
        expect(text).not.toContain(value);
      }
    }
  });

  it('TC-R1-07-07 [update rights] prb_app can change only the columns that the store changes', async () => {
    const rows = await withAdmin(world, CENTRAL, async (admin) =>
      (
        await admin.query<{ table_name: string; column_name: string }>(
          "select table_name, column_name from information_schema.column_privileges where grantee = 'prb_app' and privilege_type = 'UPDATE' and table_name like 'staff%' order by table_name, column_name",
        )
      ).rows.map((row) => `${row.table_name}.${row.column_name}`),
    );
    // No name, email, id or created_at: no store function changes them (design §16, least
    // privilege).
    expect(rows).toEqual([
      'staff_account.first_password_expires_at',
      'staff_account.password_hash',
      'staff_account.password_must_change',
      'staff_account.role',
      'staff_account.status',
      'staff_account.totp_enabled_at',
      'staff_account.totp_secret_enc',
      'staff_account.updated_at',
      'staff_permission_grant.revoked_at',
      'staff_recovery_code.used_at',
    ]);
  });

  it('TC-R1-07-08 (marker) the trigger writes the marker for the 3 staff columns', async () => {
    await world.stateC();
    const secret = fakeSecret();
    const newSecret = fakeSecret();
    const sa1 = staff({ totp_secret_enc: secret });
    const pu3 = staff({ email: 'pu3@prb.example.test', name: 'Prb User Three', role: 'prb_user' });
    const codeHash = randomBytes(32).toString('hex');
    const app = open(world.appUrl);
    try {
      await inCandidateActor(app, async (trx) => {
        await insertIn(trx, sa1);
        await insertIn(trx, pu3);
        await sql`insert into staff_recovery_code (id, account_id, code_hash, created_at) values (${randomUUID()}, ${sa1.id}, ${codeHash}, now())`.execute(
          trx,
        );
      });
      await inCandidateActor(app, (trx) =>
        sql`update staff_account set totp_secret_enc = ${newSecret} where id = ${sa1.id}`.execute(
          trx,
        ),
      );
      await inCandidateActor(app, (trx) =>
        sql`update staff_account set status = 'disabled' where id = ${sa1.id}`.execute(trx),
      );
    } finally {
      await app.destroy();
    }

    const rows = await withAdmin(world, CENTRAL, async (c) => {
      const r = await c.query<{
        table_name: string;
        operation: string;
        old_row: Record<string, unknown> | null;
        new_row: Record<string, unknown> | null;
      }>(
        "select table_name, operation, old_row, new_row from audit_change where table_name like 'staff\\_%' order by id",
      );
      return r.rows;
    });
    const changed = { redacted: true, changed: true };
    const same = { redacted: true, changed: false };
    expect(rows.map((r) => [r.table_name, r.operation, r.old_row?.id ?? r.new_row?.id])).toEqual([
      ['staff_account', 'INSERT', sa1.id],
      ['staff_account', 'INSERT', pu3.id],
      ['staff_recovery_code', 'INSERT', expect.any(String)],
      ['staff_account', 'UPDATE', sa1.id],
      ['staff_account', 'UPDATE', sa1.id],
    ]);
    const [insertSa1, insertPu3, insertCode, updateSecret, updateStatus] = rows;

    expect(insertSa1?.old_row).toBeNull();
    expect(insertSa1?.new_row).toMatchObject({
      email: sa1.email,
      role: 'super_admin',
      status: 'active',
      password_hash: changed,
      totp_secret_enc: changed,
    });
    // A null value stays JSON null.
    expect(insertPu3?.new_row).toMatchObject({ password_hash: changed, totp_secret_enc: null });
    expect(insertCode?.new_row).toMatchObject({ account_id: sa1.id, code_hash: changed });

    expect(updateSecret?.old_row).toMatchObject({ password_hash: same, totp_secret_enc: changed });
    expect(updateSecret?.new_row).toMatchObject({ password_hash: same, totp_secret_enc: changed });

    expect(updateStatus?.old_row).toMatchObject({
      status: 'active',
      password_hash: same,
      totp_secret_enc: same,
    });
    expect(updateStatus?.new_row).toMatchObject({
      email: sa1.email,
      role: 'super_admin',
      status: 'disabled',
      password_hash: same,
      totp_secret_enc: same,
    });

    const text = JSON.stringify(rows);
    for (const value of [secret, newSecret, sa1.password_hash, pu3.password_hash, codeHash]) {
      expect(text).not.toContain(value);
    }
  });
});
