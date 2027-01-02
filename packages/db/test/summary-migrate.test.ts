// R1-04 migration 0003 on databases of R1-03 (state P): the rows stay, no outbox row, and a second
// run changes nothing.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAFF_ACCOUNT_MIGRATION } from '../src/audit-triggers.js';
import { createDriveDatabase, migrateAllDrives, migrateCentral } from '../src/index.js';
import { inTestActor } from './support/actor.js';
import { driveDb, withAdmin } from './support/clients.js';
import { testFolder } from './support/folders.js';
import { describeSchema } from './support/schema-description.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

type Row = Record<string, unknown>;

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// The rows of a query of fn, as the superuser on the database.
async function rowsOf<T extends Row>(
  database: string,
  fn: (client: pg.Client) => Promise<pg.QueryResult<T>>,
): Promise<T[]> {
  return withAdmin(world, database, async (client) => (await fn(client)).rows);
}

// The rows of application as to_jsonb, in id order.
function applicationRows(database: string): Promise<{ row: Row }[]> {
  return rowsOf(database, (c) =>
    c.query<{ row: Row }>('select pg_catalog.to_jsonb(a) as row from application a order by a.id'),
  );
}

function migrationRows(database: string): Promise<Row[]> {
  return rowsOf(database, (c) =>
    c.query<Row>(
      'select name, checksum, applied_by, applied_at from schema_migration order by name collate "C"',
    ),
  );
}

// State P: only the files 0001 and 0002 in prb_central and prb_drive_drive_a.
async function stateP(): Promise<void> {
  const central = await testFolder('central', {}, undefined, {
    only: ['0001_platform', '0002_audit_log'],
  });
  const drive = await testFolder('drive', {}, undefined, {
    only: ['0001_standard_schema', '0002_audit_log'],
  });
  await world.stateR();
  await migrateCentral({ url: world.migratorUrl, migrationsDir: central });
  await createDriveDatabase({ code: 'drive_a' }, { url: world.migratorUrl, migrationsDir: drive });
}

// The row A-0001 as prb_app with the test actor.
async function insertRow(): Promise<void> {
  const pool = new pg.Pool({
    connectionString: world.urlFor('prb_app', APP_PASSWORD, driveDb('drive_a')),
    max: 1,
  });
  pool.on('error', () => undefined);
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    await inTestActor(db, (trx) =>
      sql`insert into application (application_no, name) values (${'A-0001'}, ${'Rahim Sk'})`.execute(
        trx,
      ),
    );
  } finally {
    await db.destroy();
  }
}

describe('migration 0003 on the databases of R1-03', () => {
  it('TC-R1-04-04 the migration keeps the rows, writes no outbox row, and is safe to repeat', async () => {
    await stateP();
    await insertRow();
    const DRIVE = driveDb('drive_a');
    const rowsBefore = await applicationRows(DRIVE);
    expect(rowsBefore).toHaveLength(1);
    const historyBefore = {
      central: await migrationRows('prb_central'),
      drive: await migrationRows(DRIVE),
    };

    const central = await migrateCentral({ url: world.migratorUrl });
    expect(central.applied).toEqual([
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
    const drives = await migrateAllDrives({ url: world.migratorUrl });
    // The drive also gets the file 0004 (R1-04 Q6 answer (2026-12-07): no DELETE for prb_app).
    expect(drives).toEqual({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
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
          ],
        },
      ],
      skipped: [],
    });

    const rowsAfter = await applicationRows(DRIVE);
    expect(rowsAfter).toHaveLength(1);
    const before = rowsBefore[0]?.row ?? {};
    const after = rowsAfter[0]?.row ?? {};
    for (const [column, value] of Object.entries(before)) {
      expect(after[column], column).toEqual(value);
    }
    expect(
      await rowsOf(DRIVE, (c) =>
        c.query<Row>(
          'select candidate_id, state, stage, district, summary_version::text as summary_version from application',
        ),
      ),
    ).toEqual([
      { candidate_id: null, state: null, stage: null, district: null, summary_version: '0' },
    ]);
    // The triggers of part 2 are on application, and the migration wrote no outbox row.
    expect(
      await rowsOf(DRIVE, (c) =>
        c.query<Row>(
          "select tgname from pg_trigger where tgrelid = 'application'::regclass and tgname in ('summary_outbox', 'summary_version') order by tgname collate \"C\"",
        ),
      ),
    ).toEqual([{ tgname: 'summary_outbox' }, { tgname: 'summary_version' }]);
    expect(
      await rowsOf(DRIVE, (c) => c.query<Row>('select count(*)::int as n from summary_outbox')),
    ).toEqual([{ n: 0 }]);
    const historyAfter = {
      central: await migrationRows('prb_central'),
      drive: await migrationRows(DRIVE),
    };
    expect(
      historyAfter.central.filter(
        (r) =>
          r.name !== '0003_outbox_summary' &&
          r.name !== '0004_notification_log' &&
          r.name !== '0005_audit_delete_guard' &&
          r.name !== '0006_audit_anchor' &&
          r.name !== '0006_audit_redaction' &&
          r.name !== '0007_candidate_account' &&
          r.name !== '0008_candidate_profile' &&
          r.name !== '0008_drive_config_version' &&
          r.name !== STAFF_ACCOUNT_MIGRATION &&
          r.name !== '0010_duplicate_check' &&
          r.name !== '0011_candidate_unlink' &&
          r.name !== '0012_drive_config_publish' &&
          r.name !== '0013_audit_read_index' &&
          r.name !== '0017_summary_draft' &&
          r.name !== '0019_candidate_link_reason' &&
          r.name !== '0023_drive_config_withdraw' &&
          r.name !== '0024_profile_legacy_fields' &&
          r.name !== '0025_hold_check_work' &&
          r.name !== '0026_summary_application_no_index' &&
          r.name !== '0029_audit_anchor_run' &&
          r.name !== '0030_profile_residence_state' &&
          r.name !== '0031_contact_request' &&
          r.name !== '0032_admin_login' &&
          r.name !== '0033_notification_text' &&
          r.name !== '0034_master_manage' &&
          r.name !== '0035_staff_disabled_requests' &&
          r.name !== '0036_candidate_staff_lock' &&
          r.name !== '0037_drive_config_draft' &&
          r.name !== '0038_drive_config_record' &&
          r.name !== '0039_summary_edit_count' &&
          r.name !== '0040_drive_official_pdf' &&
          // R1-142: the column obc_community, not a summary column.
          r.name !== '0041_profile_obc_community' &&
          // R1-152: a grant and a trigger of candidate_account.
          r.name !== '0042_account_identity_change' &&
          r.name !== '0044_recheck_run' &&
          // R1-170: a grant to prb_read.
          r.name !== '0045_read_role_summary',
      ),
    ).toEqual(historyBefore.central);
    expect(
      historyAfter.drive.filter(
        (r) =>
          r.name !== '0003_outbox_summary' &&
          r.name !== '0004_no_application_delete' &&
          r.name !== '0005_audit_delete_guard' &&
          r.name !== '0006_audit_redaction' &&
          r.name !== '0007_application_draft' &&
          r.name !== '0008_application_file' &&
          r.name !== '0009_audit_read_index' &&
          r.name !== '0010_draft_declarations' &&
          r.name !== '0011_application_submit' &&
          r.name !== '0012_application_fee_payment' &&
          r.name !== '0014_draft_summary_outbox' &&
          r.name !== '0015_application_document' &&
          r.name !== '0016_application_hold' &&
          r.name !== '0018_application_edit' &&
          r.name !== '0032_admin_drive_login' &&
          r.name !== '0039_summary_edit_count' &&
          r.name !== '0043_application_draft_pdf' &&
          // R1-170: the view v_application is made again.
          r.name !== '0045_read_view_answers' &&
          // R1-171: the read right on the file records.
          r.name !== '0046_read_file_records',
      ),
    ).toEqual(historyBefore.drive);

    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
    expect(await migrateAllDrives({ url: world.migratorUrl })).toEqual({
      status: 'ok',
      drives: [{ code: 'drive_a', applied: [] }],
      skipped: [],
    });

    await createDriveDatabase({ code: 'drive_c' }, { url: world.migratorUrl });
    // The description has the privileges, the column privileges, the triggers, the definition of
    // v_application, and the schema_migration rows by name and checksum.
    const schemaA = await withAdmin(world, DRIVE, describeSchema);
    const schemaC = await withAdmin(world, driveDb('drive_c'), describeSchema);
    expect(schemaA).toEqual(schemaC);

    for (const database of ['prb_central', DRIVE, driveDb('drive_c')]) {
      expect(
        await rowsOf(database, (c) =>
          c.query<Row>('select table_name, problem from audit_trigger_problems()'),
        ),
        database,
      ).toEqual([]);
    }
  });
});
