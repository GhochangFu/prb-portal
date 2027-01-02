// R1-03 migration 0002, part 1: prb_app gets no right on a new table or sequence.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDriveDatabase,
  migrateAllDrives,
  migrateCentral,
  type MigrationOptions,
} from '../src/index.js';
import { STAFF_ACCOUNT_MIGRATION } from '../src/audit-triggers.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { describeSchema } from './support/schema-description.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

// sha256 of the files 0001 at git commit 0a52e00 (the merged R1-02 files).
const CHECKSUM_CENTRAL_0001 = '0036f7420c469ec785cc230a4f1e00dc60b307577c0feab3fea02b2fe115e57f';
const CHECKSUM_DRIVE_0001 = '2b844cea15854e20212fe8a2196fadb55909bb5b2fd8900e8a173417e5d72271';

const TABLE_PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
];
const SEQUENCE_PRIVILEGES = ['USAGE', 'SELECT', 'UPDATE'];
const NEW_TABLE = 'create table t_after (id int generated always as identity, v text)';

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function opts(dir: string): MigrationOptions {
  return { url: world.migratorUrl, migrationsDir: dir };
}

// Expects that prb_app has no right on t_after and t_after_id_seq, and no default right.
async function expectNoRight(client: pg.Client): Promise<void> {
  for (const p of TABLE_PRIVILEGES) {
    const result = await client.query<{ ok: boolean }>(
      "select has_table_privilege('prb_app', 't_after', $1) as ok",
      [p],
    );
    expect(result.rows[0]?.ok, `table ${p}`).toBe(false);
  }
  for (const p of SEQUENCE_PRIVILEGES) {
    const result = await client.query<{ ok: boolean }>(
      "select has_sequence_privilege('prb_app', 't_after_id_seq', $1) as ok",
      [p],
    );
    expect(result.rows[0]?.ok, `sequence ${p}`).toBe(false);
  }
  const acl = await client.query<{ n: number }>(
    "select count(*)::int as n from pg_default_acl where defaclacl::text like '%prb_app=%'",
  );
  expect(acl.rows[0]?.n).toBe(0);
}

describe('default rights of prb_app (migration 0002)', () => {
  it('TC-R1-03-01 a new central table gives prb_app no right', async () => {
    await world.drives('drive_a', 'drive_b');
    const dir = await testFolder('central', { '9001_test_after_audit': NEW_TABLE });
    await migrateCentral(opts(dir));
    await withAdmin(world, 'prb_central', expectNoRight);
    await withLogin(
      world,
      { user: 'prb_app', password: APP_PASSWORD },
      'prb_central',
      async (app) => {
        expect(await sqlState(app.query('select * from t_after'))).toBe('42501');
        expect(await sqlState(app.query("insert into t_after (v) values ('x')"))).toBe('42501');
      },
    );
  });

  it('TC-R1-03-02 a new drive table gives prb_app no right', async () => {
    await world.drives('drive_a', 'drive_b');
    const dir = await testFolder('drive', { '9201_test_after_audit': NEW_TABLE });
    await migrateAllDrives(opts(dir));
    await createDriveDatabase({ code: 'drive_n' }, opts(dir));
    for (const code of ['drive_a', 'drive_b', 'drive_n']) {
      await withAdmin(world, driveDb(code), expectNoRight);
    }
    for (const code of ['drive_a', 'drive_n']) {
      await withLogin(
        world,
        { user: 'prb_app', password: APP_PASSWORD },
        driveDb(code),
        async (app) => {
          expect(await sqlState(app.query('select * from t_after'))).toBe('42501');
        },
      );
    }
  });

  it('TC-R1-03-04 an R1-02 database gets the new files, and a second run changes nothing', async () => {
    // State U: the databases as R1-02 made them (only the files 0001).
    const centralOld = await testFolder('central', {}, undefined, { only: ['0001_platform'] });
    const driveOld = await testFolder('drive', {}, undefined, { only: ['0001_standard_schema'] });
    await world.stateR();
    await migrateCentral(opts(centralOld));
    await createDriveDatabase({ code: 'drive_a' }, opts(driveOld));
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      await client.query(
        "insert into application (application_no, name) values ('A-0001', 'Rahim Sk')",
      );
    });

    const record = async (database: string, withData: boolean): Promise<unknown> =>
      withAdmin(world, database, async (client) => {
        const history = await client.query(
          'select name, checksum, applied_by, applied_at from schema_migration order by name collate "C"',
        );
        const application = withData
          ? await client.query('select * from application order by id')
          : { rows: [] };
        return { history: history.rows, application: application.rows };
      });
    const beforeCentral = await record('prb_central', false);
    const beforeDrive = await record(driveDb('drive_a'), true);

    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({
      applied: [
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
      ],
    });
    const result = await migrateAllDrives({ url: world.migratorUrl });
    // The drive file 0004: R1-04 Q6 answer (2026-12-07), no DELETE for prb_app.
    expect(result).toMatchObject({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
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
          ],
        },
      ],
    });

    // The rows of 0001 and the data rows have the same values as before.
    const keepOld = (after: unknown, before: unknown): void => {
      const a = after as { history: { name: string }[]; application: unknown[] };
      const b = before as { history: unknown[]; application: unknown[] };
      expect(a.history.filter((row) => row.name.startsWith('0001_'))).toEqual(b.history);
      // The 6 columns of 0003 and the 8 columns of 0010 (R1-16) are new: each old row has the
      // same values in the old columns.
      const NEW = [
        'candidate_id',
        'state',
        'stage',
        'district',
        'summary_version',
        'changed_at',
        'config_version',
        'rules_version',
        'profile_snapshot',
        'place',
        'declaration',
        'checklist',
        'declarations',
        'submitted_at',
        // R1-22 (drive 0018): the edit count.
        'edit_count',
      ];
      const oldColumns = (rows: unknown[]): unknown[] =>
        rows.map((row) =>
          Object.fromEntries(Object.entries(row as object).filter(([name]) => !NEW.includes(name))),
        );
      expect(oldColumns(a.application)).toEqual(oldColumns(b.application));
    };
    keepOld(await record('prb_central', false), beforeCentral);
    keepOld(await record(driveDb('drive_a'), true), beforeDrive);

    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [{ code: 'drive_a', applied: [] }],
    });

    await createDriveDatabase({ code: 'drive_c' }, { url: world.migratorUrl });
    const schemaA = await withAdmin(world, driveDb('drive_a'), describeSchema);
    const schemaC = await withAdmin(world, driveDb('drive_c'), describeSchema);
    expect(schemaA).toBe(schemaC);

    const checksum = async (database: string, name: string): Promise<string | undefined> =>
      withAdmin(world, database, async (client) => {
        const rows = await client.query<{ checksum: string }>(
          'select checksum from schema_migration where name = $1',
          [name],
        );
        return rows.rows[0]?.checksum;
      });
    expect(await checksum('prb_central', '0001_platform')).toBe(CHECKSUM_CENTRAL_0001);
    expect(await checksum(driveDb('drive_a'), '0001_standard_schema')).toBe(CHECKSUM_DRIVE_0001);
  });
});
