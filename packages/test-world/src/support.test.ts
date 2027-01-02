// The support functions of the test world: state U, the logins of the test-case file, psql in the
// container, the copies of the migration folders, the error helpers and the second server.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { STAFF_ACCOUNT_MIGRATION } from '@prb/db';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_PASSWORD,
  APP,
  driveDb,
  OTP_DIR,
  OTP_DIR_PASSWORD,
  RECORDER,
  RECORDER_PASSWORD,
  rejection,
  seedCandidateAccount,
  SQL_USER_1,
  SQL_WRITER_1,
  sqlState,
  startAuditWorld,
  startSecondServer,
  testFolder,
  withAdmin,
  withLogin,
  type AuditWorld,
} from './index.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

async function history(database: string): Promise<string[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ name: string }>(
      'select name from schema_migration order by name collate "C"',
    );
    return result.rows.map((r) => r.name);
  });
}

describe('the support of the test world', () => {
  it('TC-R1-03-51 (world support) containerDatabase is the database the container was made with', async () => {
    // The health check of the container (pg_isready) connects to this database.
    const admin = await world.admin(world.containerDatabase);
    try {
      const result = await admin.query<{ db: string }>('select current_database() as db');
      expect(result.rows[0]?.db).toBe(world.containerDatabase);
    } finally {
      await admin.end();
    }
    expect(world.containerDatabase).not.toMatch(/^(postgres|prb_)/);
  });

  it('TC-R1-03-51 (world support) state U has only the files 0001', async () => {
    await world.stateU();
    expect(await history(CENTRAL)).toEqual(['0001_platform']);
    expect(await history(DRIVE)).toEqual(['0001_standard_schema']);
    const databases = await withAdmin(world, 'postgres', async (admin) => {
      const result = await admin.query<{ datname: string }>(
        "select datname from pg_database where datname like 'prb\\_%' order by datname",
      );
      return result.rows.map((r) => r.datname);
    });
    expect(databases).toEqual([CENTRAL, DRIVE]);
    const audit = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ t: string | null }>(
        "select to_regclass('public.audit_change')::text as t",
      );
      return result.rows[0]?.t;
    });
    expect(audit).toBeNull();
  });

  it('TC-R1-03-51 (world support) state A has all files; link() without a database links each one', async () => {
    await world.stateA();
    expect(await history(CENTRAL)).toEqual([
      '0001_platform',
      '0002_audit_log',
      '0003_outbox_summary',
      '0004_notification_log',
      '0005_audit_delete_guard',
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
    ]);
    expect(await history(DRIVE)).toEqual([
      '0001_standard_schema',
      '0002_audit_log',
      '0003_outbox_summary',
      '0004_no_application_delete',
      '0005_audit_delete_guard',
      '0006_audit_redaction',
      '0007_application_draft',
      '0008_application_file',
      '0009_audit_read_index',
      '0010_draft_declarations',
      '0011_application_submit',
      '0012_application_fee_payment',
      '0014_draft_summary_outbox',
      '0015_application_document',
      '0016_application_hold',
      '0018_application_edit',
      '0032_admin_drive_login',
      '0039_summary_edit_count',
      '0043_application_draft_pdf',
      '0045_read_view_answers',
      '0046_read_file_records',
    ]);
    expect(await world.link()).toEqual({
      'prb_central.audit_event': 0,
      'prb_central.audit_change': 0,
      'prb_drive_drive_a.audit_event': 0,
      'prb_drive_drive_a.audit_change': 0,
      'prb_drive_drive_b.audit_event': 0,
      'prb_drive_drive_b.audit_change': 0,
    });
    expect(await world.link(DRIVE)).toEqual({ audit_event: 0, audit_change: 0 });
  });

  it('TC-R1-03-51 (world support) sql_user_1 and sql_writer_1 have the rights of the test-case file', async () => {
    await world.stateA();
    // Twice: the roles stay on the server; the second call only grants again.
    for (let i = 0; i < 2; i += 1) {
      await world.sqlUser1();
      await world.sqlWriter1();
    }
    await withLogin(world, SQL_USER_1, CENTRAL, async (client) => {
      expect((await client.query('select 1')).rowCount).toBe(1);
    });
    await withLogin(world, SQL_USER_1, DRIVE, async (client) => {
      expect((await client.query('select * from v_application')).rowCount).toBe(0);
      expect(await sqlState(client.query('select * from application'))).toBe('42501');
    });
    await withLogin(world, SQL_WRITER_1, DRIVE, async (client) => {
      expect((await client.query('select * from application')).rowCount).toBe(0);
      expect(
        await sqlState(
          client.query("insert into application (application_no, name) values ('A-0001', 'R')"),
        ),
      ).toBe('42501');
    });
    expect(
      await sqlState(world.as(SQL_WRITER_1.user, SQL_WRITER_1.password, 'prb_drive_drive_b')),
    ).toBe('42501');
  });

  it('TC-R1-06-06 (world support) otpDirUrl, recorderUrl and seedCandidateAccount', async () => {
    await world.stateA();
    expect(OTP_DIR).toEqual({ user: 'prb_otp_dir', password: OTP_DIR_PASSWORD });
    // R1-117: the login of the admin group of the API.
    expect(world.adminGroupUrl).toBe(world.urlFor('prb_admin', ADMIN_PASSWORD, CENTRAL));
    expect(world.otpDirUrl).toBe(world.urlFor('prb_otp_dir', OTP_DIR_PASSWORD, CENTRAL));
    // R1-108: the login of the process that records a version.
    expect(RECORDER).toEqual({ user: 'prb_recorder', password: RECORDER_PASSWORD });
    expect(world.recorderUrl).toBe(world.urlFor('prb_recorder', RECORDER_PASSWORD, CENTRAL));

    const first = await seedCandidateAccount(world, {
      mobile: '9876500001',
      email: 'ananya@example.test',
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
    });
    const second = await seedCandidateAccount(world, {
      mobile: '9876500002',
      email: 'rahaman@example.test',
    });
    expect(first.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(first.registrationNo).toMatch(/^WBPRB[0-9]{2}R0000001$/);
    expect(second.registrationNo).toMatch(/^WBPRB[0-9]{2}R0000002$/);

    const rows = await withAdmin(world, CENTRAL, async (admin) => {
      const result = await admin.query<{
        id: string;
        registration_no: string;
        name: string;
        dob: string;
        mobile: string;
        email: string;
        password_hash: string;
      }>(
        "select id::text as id, registration_no, name, to_char(date_of_birth, 'YYYY-MM-DD') as dob, mobile, email, password_hash from candidate_account order by registration_no",
      );
      return result.rows;
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      id: first.id,
      registration_no: first.registrationNo,
      name: 'ANANYA MONDAL',
      dob: '2003-08-14',
      mobile: '9876500001',
      email: 'ananya@example.test',
    });
    expect(rows[1]).toMatchObject({ id: second.id, mobile: '9876500002' });
    for (const row of rows) {
      expect(row.password_hash).toMatch(
        /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
      );
    }
    expect(rows[0]?.password_hash).not.toBe(rows[1]?.password_hash);

    // The audit trigger wrote 1 INSERT row for each account, with the marker.
    const changes = await withAdmin(world, CENTRAL, async (admin) => {
      const result = await admin.query<{ operation: string; hash: unknown }>(
        "select operation, new_row -> 'password_hash' as hash from audit_change where table_name = 'candidate_account' order by id",
      );
      return result.rows;
    });
    expect(changes).toEqual([
      { operation: 'INSERT', hash: { redacted: true, changed: true } },
      { operation: 'INSERT', hash: { redacted: true, changed: true } },
    ]);

    // The directory login finds the mobile number of an account through the function only.
    const directory = new pg.Client({ connectionString: world.otpDirUrl });
    directory.on('error', () => undefined);
    await directory.connect();
    try {
      const found = await directory.query<{ found: boolean }>(
        'select candidate_has_mobile($1) as found',
        ['9876500001'],
      );
      expect(found.rows).toEqual([{ found: true }]);
      expect(await sqlState(directory.query('select id from candidate_account'))).toBe('42501');
    } finally {
      await directory.end();
    }
  });

  it('TC-R1-03-51 (world support) psql runs a script in the container as the login', async () => {
    await world.stateA();
    const ok = await world.psql(APP, DRIVE, 'select current_user;\n');
    expect(ok.exitCode).toBe(0);
    expect(ok.output).toContain('prb_app');
    const failed = await world.psql(APP, DRIVE, 'select 1 / 0;\nselect 2;\n');
    expect(failed.exitCode).not.toBe(0);
    expect(failed.output).toContain('division by zero');
  });

  it('TC-R1-03-51 (world support) appDb with a pool of 1 uses one connection as prb_app', async () => {
    await world.stateA();
    const db = world.appDb(DRIVE, 1);
    const read = async (): Promise<unknown> =>
      (
        await sql<{
          pid: number;
          user: string;
        }>`select pg_backend_pid() as pid, current_user as user`.execute(db)
      ).rows[0];
    const first = await read();
    expect(first).toMatchObject({ user: 'prb_app' });
    expect(await read()).toEqual(first);
    expect(world.appUrl).toContain('/prb_central');
    expect(world.urlFor('u', 'p', 'd')).toMatch(/^postgres(ql)?:\/\/u:p@.+\/d$/);
  });

  it('TC-R1-03-51 (world support) testFolder copies a migration folder with extra and edited files', async () => {
    const all = await testFolder(
      'drive',
      { '9001_test': 'select 1;' },
      { name: '0001_standard_schema', change: (text) => `${text}\n-- edited\n` },
    );
    expect((await readdir(all)).sort()).toEqual([
      '0001_standard_schema.sql',
      '0002_audit_log.sql',
      '0003_outbox_summary.sql',
      '0004_no_application_delete.sql',
      '0005_audit_delete_guard.sql',
      '0006_audit_redaction.sql',
      '0007_application_draft.sql',
      '0008_application_file.sql',
      '0009_audit_read_index.sql',
      '0010_draft_declarations.sql',
      '0011_application_submit.sql',
      '0012_application_fee_payment.sql',
      '0014_draft_summary_outbox.sql',
      '0015_application_document.sql',
      '0016_application_hold.sql',
      '0018_application_edit.sql',
      '0032_admin_drive_login.sql',
      '0039_summary_edit_count.sql',
      '0043_application_draft_pdf.sql',
      '0045_read_view_answers.sql',
      '0046_read_file_records.sql',
      '9001_test.sql',
    ]);
    expect(await readFile(join(all, '0001_standard_schema.sql'), 'utf8')).toMatch(/-- edited\n$/);
    const only = await testFolder('central', {}, undefined, { only: ['0001_platform'] });
    expect(await readdir(only)).toEqual(['0001_platform.sql']);
  });

  it('TC-R1-03-51 (world support) rejection and sqlState', async () => {
    expect(await rejection(Promise.reject(new Error('x')))).toEqual(new Error('x'));
    expect(await rejection(rejection(Promise.resolve()))).toEqual(
      new Error('the call did not reject'),
    );
    expect(await sqlState(Promise.reject(new Error('x')))).toBeUndefined();
    await withAdmin(world, 'postgres', async (admin) => {
      expect(await sqlState(admin.query('select 1 / 0'))).toBe('22012');
    });
  });

  it('TC-R1-03-51 (world support) a second server keeps its address after stop and start', async () => {
    const second = await startSecondServer();
    const ping = async (): Promise<unknown> => {
      const client = new pg.Client({ connectionString: second.adminUrl });
      client.on('error', () => undefined);
      await client.connect();
      try {
        return (await client.query<{ one: number }>('select 1 as one')).rows[0]?.one;
      } finally {
        await client.end();
      }
    };
    try {
      expect(new URL(second.adminUrl).port).toBe(String(second.port));
      expect(await ping()).toBe(1);
      await second.stop();
      expect(await rejection(ping())).toBeInstanceOf(Error);
      await second.start();
      expect(await ping()).toBe(1);
    } finally {
      await second.remove();
    }
  });

  it('TC-R1-29-06 (world support) serverLog has the lines that the server wrote before the call', async () => {
    // A LOG message goes to the server log with the default log_min_messages.
    await withAdmin(world, 'postgres', (admin) =>
      admin.query("do $$ begin raise log 'prb-world-support-log-line'; end $$"),
    );
    const log = await world.serverLog();
    expect(log).toContain('prb-world-support-log-line');
    expect(log).toContain('database system is ready to accept connections');
  });

  it('TC-R1-29-06 (world support) serverLog keeps each multibyte character whole', async () => {
    // 20 lines of Bengali text (3 bytes for each letter), about 230 kB in all: the log stream gives
    // them in more than 1 chunk. Each line is shorter than 16 KiB: Docker cuts a longer line into
    // parts, and its log driver puts U+FFFD in place of a letter at a cut.
    const bengali = 'সৌরভ পাল '.repeat(500);
    await withAdmin(world, 'postgres', async (admin) => {
      await admin.query("select pg_catalog.set_config('test_world.text', $1, false)", [bengali]);
      await admin.query(
        "do $$ begin for i in 1..20 loop raise log 'prb-bn %', pg_catalog.current_setting('test_world.text'); end loop; end $$",
      );
    });
    const log = await world.serverLog();
    const lines = log.split('\n').filter((line) => line.includes('LOG:  prb-bn '));
    expect(lines).toHaveLength(20);
    for (const line of lines) expect(line.endsWith(`prb-bn ${bengali}`)).toBe(true);
  });
});
