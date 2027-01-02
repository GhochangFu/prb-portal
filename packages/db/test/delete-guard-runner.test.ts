// R1-42 migration 0005, part 2: the trigger audit_delete_guard in the 2 trigger checks and in the
// migration runner, releaseClaim, and the test helpers that delete rows.
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditTriggerProblems,
  CANDIDATE_PROFILE_MIGRATION,
  DELETE_GUARD_MIGRATION,
  REDACTION_MIGRATION,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';
import { createDriveDatabase, migrateAllDrives, migrateCentral } from '../src/index.js';
import { executeMigrationSql } from '../src/migration-sql.js';
import { releaseClaim } from '../src/registry.js';
import type { CentralDatabase } from '../src/schema.js';
import { withTestActor } from './support/actor.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { describeSchema } from './support/schema-description.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const GUARD_PROBLEM = (table: string): { table_name: string; problem: string }[] => [
  { table_name: table, problem: 'audit_delete_guard' },
];

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// Both checks in 1 superuser transaction of the database, after `prepare`; the transaction rolls
// back at the end.
async function bothChecks(
  database: string,
  prepare: string,
): Promise<{ runner: unknown[]; fn: unknown[] }> {
  const url = new URL(world.adminUrl);
  url.pathname = `/${database}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
  pool.on('error', () => undefined);
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    const out: { runner: unknown[]; fn: unknown[] } = { runner: [], fn: [] };
    await db
      .transaction()
      .execute(async (trx) => {
        if (prepare !== '') {
          await executeMigrationSql(trx, { name: '9299_test_prepare', sql: prepare, checksum: '' });
        }
        out.runner = await auditTriggerProblems(trx);
        out.fn = (
          await sql`select table_name, problem from audit_trigger_problems()`.execute(trx)
        ).rows;
        throw new Error('rollback');
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error && error.message === 'rollback')) throw error;
      });
    return out;
  } finally {
    await db.destroy();
  }
}

async function guardOf(
  database: string,
  table: string,
): Promise<{ type: number; enabled: string }[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ type: number; enabled: string }>(
      "select tgtype::int as type, tgenabled::text as enabled from pg_trigger where tgname = 'audit_delete_guard' and tgrelid = $1::regclass",
      [`public.${table}`],
    );
    return r.rows;
  });
}

async function historyNames(database: string): Promise<string[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ name: string }>(
      'select name from schema_migration order by name collate "C"',
    );
    return r.rows.map((row) => row.name);
  });
}

async function lastChangeId(database: string): Promise<string> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_change',
    );
    return r.rows[0]?.id ?? '0';
  });
}

interface ChangeRow {
  table_name: string;
  operation: string;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
  reason: string | null;
  row_key: unknown;
  new_row: unknown;
}

async function changesAfter(database: string, id: string): Promise<ChangeRow[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<ChangeRow>(
      'select table_name, operation, db_user, actor_id, actor_role, reason, row_key, new_row from audit_change where id > $1::bigint order by id',
      [id],
    );
    return r.rows;
  });
}

async function realNames(kind: 'central' | 'drive', upTo: string): Promise<string[]> {
  const dir = fileURLToPath(new URL(`../migrations/${kind}/`, import.meta.url));
  return (await readdir(dir))
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.slice(0, -4))
    .filter((n) => n <= upTo)
    .sort();
}

async function insertApplications(...numbers: string[]): Promise<void> {
  await withLogin(world, APP, DRIVE_A, async (app) => {
    await withTestActor(app, async () => {
      for (const no of numbers) {
        await app.query('insert into application (application_no, name) values ($1, $2)', [
          no,
          'Rahim Sk',
        ]);
      }
    });
  });
}

describe('R1-42 the trigger checks', () => {
  beforeAll(async () => {
    await world.drives('drive_a', 'drive_b');
  });

  it('TC-R1-42-51 both checks find no problem after 0005', async () => {
    for (const database of [CENTRAL, DRIVE_A]) {
      expect(await bothChecks(database, '')).toEqual({ runner: [], fn: [] });
      await withLogin(world, APP, database, async (app) => {
        const r = await app.query('select table_name, problem from audit_trigger_problems()');
        expect(r.rows).toEqual([]);
      });
    }
  });

  it('TC-R1-42-52 a missing guard is reported', async () => {
    const out = await bothChecks(CENTRAL, 'drop trigger audit_delete_guard on drive_statistic');
    expect(out).toEqual({
      runner: GUARD_PROBLEM('drive_statistic'),
      fn: GUARD_PROBLEM('drive_statistic'),
    });
  });

  it('TC-R1-42-53 a disabled guard is reported; ENABLE ALWAYS is enabled', async () => {
    for (const mode of ['disable', 'enable replica']) {
      const out = await bothChecks(
        DRIVE_A,
        `alter table application ${mode} trigger audit_delete_guard`,
      );
      expect(out, mode).toEqual({
        runner: GUARD_PROBLEM('application'),
        fn: GUARD_PROBLEM('application'),
      });
    }
    expect(
      await bothChecks(DRIVE_A, 'alter table application enable always trigger audit_delete_guard'),
    ).toEqual({ runner: [], fn: [] });
  });

  it('TC-R1-42-54 a changed guard is reported', async () => {
    const drop = 'drop trigger audit_delete_guard on application; ';
    const right = 'on application for each statement';
    const forms = [
      `create trigger audit_delete_guard before delete ${right} execute function audit_require_context()`,
      `create trigger audit_delete_guard before truncate ${right} execute function audit_require_context()`,
      `create trigger audit_delete_guard after delete or truncate ${right} execute function audit_require_context()`,
      'create trigger audit_delete_guard before delete on application for each row execute function audit_require_context()',
      `create function t_noop() returns trigger language plpgsql as $$ begin return null; end $$; create trigger audit_delete_guard before delete or truncate ${right} execute function t_noop()`,
      'create trigger audit_delete_guard before delete on application for each row when (false) execute function audit_require_context()',
      `create trigger audit_delete_guard before delete or truncate ${right} execute function audit_require_context('x')`,
    ];
    for (const form of forms) {
      expect(await bothChecks(DRIVE_A, drop + form), form).toEqual({
        runner: GUARD_PROBLEM('application'),
        fn: GUARD_PROBLEM('application'),
      });
    }
  });
});

describe('R1-42 the migration runner', () => {
  it('TC-R1-42-55 a file that disables or changes the guard fails', async () => {
    await world.drives('drive_a', 'drive_b');
    const central = await testFolder('central', {
      '9050_test_guard_disabled': 'alter table drive_statistic disable trigger audit_delete_guard',
    });
    const error = await rejection(
      migrateCentral({ url: world.migratorUrl, migrationsDir: central }),
    );
    expect(error).toMatchObject({
      code: 'audit_trigger_disabled',
      migration: '9050_test_guard_disabled',
      detail: 'drive_statistic: audit_delete_guard',
    });
    const drive = await testFolder('drive', {
      '9250_test_guard_before_delete':
        'drop trigger audit_delete_guard on application; create trigger audit_delete_guard before delete on application for each statement execute function audit_require_context();',
    });
    const result = await migrateAllDrives({ url: world.migratorUrl, migrationsDir: drive });
    expect(result).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_a',
      reason: 'audit_trigger_disabled',
      detail: 'application: audit_delete_guard',
    });
    expect(await historyNames(CENTRAL)).not.toContain('9050_test_guard_disabled');
    expect(await historyNames(DRIVE_A)).not.toContain('9250_test_guard_before_delete');
    expect(await guardOf(CENTRAL, 'drive_statistic')).toEqual([{ type: 42, enabled: 'O' }]);
    expect(await guardOf(DRIVE_A, 'application')).toEqual([{ type: 42, enabled: 'O' }]);
  });

  it('TC-R1-42-56 a dropped guard is made again; a dropped function fails the file', async () => {
    await world.drives('drive_a');
    const first = await testFolder('central', {
      '9051_test_guard_dropped': 'drop trigger audit_delete_guard on drive_statistic',
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: first });
    expect(await historyNames(CENTRAL)).toContain('9051_test_guard_dropped');
    expect(await guardOf(CENTRAL, 'drive_statistic')).toEqual([{ type: 42, enabled: 'O' }]);

    await world.drives('drive_a');
    const second = await testFolder('central', {
      '9052_test_function_dropped': 'drop function audit_require_context() cascade',
    });
    const error = await rejection(
      migrateCentral({ url: world.migratorUrl, migrationsDir: second }),
    );
    expect(error).toMatchObject({ code: 'migration_failed', sqlState: '42883' });
    expect(await historyNames(CENTRAL)).not.toContain('9052_test_function_dropped');
    expect(await guardOf(CENTRAL, 'drive_statistic')).toEqual([{ type: 42, enabled: 'O' }]);
  });

  it('TC-R1-42-57 a new table gets the guard', async () => {
    await world.drives('drive_a', 'drive_b');
    const table = 'create table t_new (id int primary key, v text)';
    await migrateCentral({
      url: world.migratorUrl,
      migrationsDir: await testFolder('central', { '9053_test_new_table': table }),
    });
    expect(
      await migrateAllDrives({
        url: world.migratorUrl,
        migrationsDir: await testFolder('drive', { '9253_test_new_table': table }),
      }),
    ).toMatchObject({ status: 'ok' });
    for (const database of [CENTRAL, DRIVE_A, driveDb('drive_b')]) {
      expect(await guardOf(database, 't_new')).toEqual([{ type: 42, enabled: 'O' }]);
      expect(await bothChecks(database, '')).toEqual({ runner: [], fn: [] });
    }
    const before = await lastChangeId(CENTRAL);
    await withLogin(world, MIGRATOR, CENTRAL, async (c) => {
      await c.query("insert into t_new values (1, 'রহিম')");
      const error = (await rejection(c.query('delete from t_new'))) as pg.DatabaseError;
      expect(error.message).toBe('audit_delete_context_missing');
    });
    const rows = await changesAfter(CENTRAL, before);
    expect(rows).toEqual([
      expect.objectContaining({
        table_name: 't_new',
        operation: 'INSERT',
        db_user: 'prb_migrator',
        new_row: { id: 1, v: 'রহিম' },
      }),
    ]);
  });

  it('TC-R1-42-58 an existing database gets 0005 and keeps its data', async () => {
    const central4 = await testFolder('central', {}, undefined, {
      only: await realNames('central', '0004_notification_log'),
    });
    const drive4 = await testFolder('drive', {}, undefined, {
      only: await realNames('drive', '0004_no_application_delete'),
    });
    await world.stateR();
    await migrateCentral({ url: world.migratorUrl, migrationsDir: central4 });
    for (const code of ['drive_a', 'drive_b']) {
      await createDriveDatabase({ code }, { url: world.migratorUrl, migrationsDir: drive4 });
    }
    await insertApplications('A-0001', 'A-0002');
    const data = async (): Promise<unknown[]> =>
      withAdmin(
        world,
        DRIVE_A,
        async (c) =>
          (await c.query<Record<string, unknown>>('select * from application order by id')).rows,
      );
    const rowsBefore = await data();
    const before = {
      [CENTRAL]: await lastChangeId(CENTRAL),
      [DRIVE_A]: await lastChangeId(DRIVE_A),
    };

    expect(await migrateCentral({ url: world.migratorUrl })).toMatchObject({
      applied: [
        DELETE_GUARD_MIGRATION,
        '0006_audit_anchor',
        REDACTION_MIGRATION,
        '0007_candidate_account',
        CANDIDATE_PROFILE_MIGRATION,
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
    const drives = await migrateAllDrives({ url: world.migratorUrl });
    expect(drives).toMatchObject({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
            DELETE_GUARD_MIGRATION,
            REDACTION_MIGRATION,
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
          ],
        },
        {
          code: 'drive_b',
          applied: [
            DELETE_GUARD_MIGRATION,
            REDACTION_MIGRATION,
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
          ],
        },
      ],
    });
    // R1-16: the 8 submit columns of drive file 0011 are new and null in each old row.
    const SUBMIT_COLUMNS = [
      'config_version',
      'rules_version',
      'profile_snapshot',
      'place',
      'declaration',
      'checklist',
      'declarations',
      'submitted_at',
    ];
    const rowsAfter = (await data()) as Record<string, unknown>[];
    for (const row of rowsAfter) {
      expect(SUBMIT_COLUMNS.map((name) => row[name])).toEqual(SUBMIT_COLUMNS.map(() => null));
      // R1-22: the edit count of drive file 0018 is new and 0 in each old row.
      expect(row.edit_count).toBe(0);
    }
    const NEW_COLUMNS = [...SUBMIT_COLUMNS, 'edit_count'];
    expect(
      rowsAfter.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([name]) => !NEW_COLUMNS.includes(name))),
      ),
    ).toEqual(rowsBefore);
    for (const database of [CENTRAL, DRIVE_A]) {
      const ops = (await changesAfter(database, before[database] ?? '0')).map((r) => r.operation);
      expect(ops.filter((op) => op === 'DELETE' || op === 'TRUNCATE')).toEqual([]);
    }
    expect(await guardOf(DRIVE_A, 'application')).toEqual([{ type: 42, enabled: 'O' }]);
    expect(await guardOf(CENTRAL, 'notification_log')).toEqual([{ type: 42, enabled: 'O' }]);

    expect(await migrateCentral({ url: world.migratorUrl })).toMatchObject({ applied: [] });
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [
        { code: 'drive_a', applied: [] },
        { code: 'drive_b', applied: [] },
      ],
    });
    await createDriveDatabase({ code: 'drive_c' }, { url: world.migratorUrl });
    const a = await withAdmin(world, DRIVE_A, describeSchema);
    const c = await withAdmin(world, driveDb('drive_c'), describeSchema);
    expect(a).toBe(c);
  });

  it('TC-R1-42-59 a file before 0005 does not need the guard', async () => {
    const c4 = await realNames('central', '0004_notification_log');
    const d4 = await realNames('drive', '0004_no_application_delete');
    const old = { '0004_zz_test_old_table': 'create table t_old (id int primary key)' };
    await world.stateR();
    await migrateCentral({
      url: world.migratorUrl,
      migrationsDir: await testFolder('central', old, undefined, { only: c4 }),
    });
    await createDriveDatabase(
      { code: 'drive_o' },
      {
        url: world.migratorUrl,
        migrationsDir: await testFolder('drive', {}, undefined, { only: d4 }),
      },
    );
    expect(await guardOf(CENTRAL, 't_old')).toEqual([]);

    const central = await migrateCentral({
      url: world.migratorUrl,
      migrationsDir: await testFolder('central', old, undefined, {
        only: [...c4, DELETE_GUARD_MIGRATION],
      }),
    });
    expect(central).toMatchObject({ applied: [DELETE_GUARD_MIGRATION] });
    const drives = await migrateAllDrives({
      url: world.migratorUrl,
      migrationsDir: await testFolder('drive', {}, undefined, {
        only: [...d4, DELETE_GUARD_MIGRATION],
      }),
    });
    expect(drives).toMatchObject({
      status: 'ok',
      drives: [{ code: 'drive_o', applied: [DELETE_GUARD_MIGRATION] }],
    });
    expect(await guardOf(CENTRAL, 't_old')).toEqual([{ type: 42, enabled: 'O' }]);
    // R1-06: a database at 0005 is a state before 0006. The runner query reports the body of
    // audit_record_change() of 0005, and the 0005 function does not; the runner does not fail on
    // it before 0006 (redactionRequired is false: the runs above gave no error).
    for (const database of [CENTRAL, driveDb('drive_o')]) {
      expect(await bothChecks(database, '')).toEqual({
        runner: [{ table_name: 'audit_record_change', problem: 'redaction_list_changed' }],
        fn: [],
      });
    }
  });
});

describe('R1-42 releaseClaim', () => {
  it('TC-R1-42-62 releaseClaim leaves a row that is not in state creating', async () => {
    await world.drives('drive_a');
    const before = await lastChangeId(CENTRAL);
    const pool = new pg.Pool({ connectionString: world.migratorUrl, max: 1 });
    pool.on('error', () => undefined);
    const db = new Kysely<CentralDatabase>({ dialect: new PostgresDialect({ pool }) });
    try {
      await releaseClaim(db, 'drive_a');
    } finally {
      await db.destroy();
    }
    const state = await withAdmin(world, CENTRAL, async (c) =>
      c.query<{ state: string }>("select state from drive_database where drive_code = 'drive_a'"),
    );
    expect(state.rows).toEqual([{ state: 'ready' }]);
    expect(
      (await changesAfter(CENTRAL, before)).filter((r) => r.table_name === 'drive_database'),
    ).toEqual([]);
  });
});
