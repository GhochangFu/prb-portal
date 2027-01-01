// R1-41: the central migration 0006 adds the reasons anchor_mismatch, anchor_missing and
// anchor_orphan (owner review of #35) to audit_chain_check. The rows and the applied files that exist do not change, and prb_app keeps SELECT and INSERT only.
import { migrateCentral, STAFF_ACCOUNT_MIGRATION } from '@prb/db';
import { sqlState, startAuditWorld, testFolder, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAudit, type AuditContext } from '../src/index.js';

const CENTRAL = 'prb_central';
const CTX: AuditContext = {
  actorId: 'audit-chain-check',
  actorRole: 'system',
  action: 'audit.chain_check',
  ip: null,
};
const REASONS = [
  'anchor_mismatch',
  'anchor_missing',
  'anchor_orphan',
  'hash_mismatch',
  'prev_hash_mismatch',
  'missing_row',
  'copy_mismatch',
  'trigger_missing',
  'unlinked_row_too_old',
];

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

function insertCheck(reason: string): Promise<unknown> {
  return withAudit(world.appDb(CENTRAL), CTX, (trx) =>
    sql`insert into public.audit_chain_check (database_name, table_name, status,
        checked_rows, last_seq, first_broken_seq, reason)
      values ('prb_central', 'audit_event', 'broken', 0, null, null, ${reason})`.execute(trx),
  );
}

type Row = Record<string, unknown>;

async function checkRows(): Promise<Row[]> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<Row>(
      // R1-43: the column first_checked_seq of 0029 (null in each row here) is not compared.
      "select (pg_catalog.to_jsonb(c) - 'first_checked_seq')::text as row from audit_chain_check c order by id",
    );
    return r.rows;
  });
}

async function history(): Promise<Row[]> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<Row>(
      'select name, checksum, applied_by, applied_at from schema_migration order by name collate "C"',
    );
    return r.rows;
  });
}

async function lastChangeId(): Promise<number> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<{ id: number }>(
      'select coalesce(max(id), 0)::int as id from audit_change',
    );
    return r.rows[0]?.id ?? 0;
  });
}

async function changesAfter(id: number): Promise<Row[]> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<Row>(
      "select table_name, operation, actor_role, new_row->>'reason' as reason from audit_change where id > $1 order by id",
      [id],
    );
    return r.rows;
  });
}

describe('migration 0006_audit_anchor', () => {
  it('TC-R1-41-36 the migration 0006 adds the reasons anchor_mismatch, anchor_missing and anchor_orphan and keeps the rows', async () => {
    await world.stateP();
    const five = await testFolder('central', {}, undefined, {
      only: [
        '0001_platform',
        '0002_audit_log',
        '0003_outbox_summary',
        '0004_notification_log',
        '0005_audit_delete_guard',
      ],
    });
    expect(await migrateCentral({ url: world.migratorUrl, migrationsDir: five })).toEqual({
      applied: ['0003_outbox_summary', '0004_notification_log', '0005_audit_delete_guard'],
    });

    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        "insert into audit_chain_check (database_name, table_name, status, reason) values ('prb_central', 'audit_event', 'ok', null), ('prb_central', 'audit_event', 'broken', 'hash_mismatch'), ('prb_central', 'audit_event', 'broken', 'copy_mismatch')",
      );
    });
    const checksBefore = await checkRows();
    const historyBefore = await history();
    expect(checksBefore).toHaveLength(3);
    expect(historyBefore).toHaveLength(5);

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
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });

    const historyAfter = await history();
    // R1-06: the files 0006_audit_redaction and 0007_candidate_account sort after 0006_audit_anchor.
    // R1-12: the file 0008_candidate_profile too.
    // R1-07: the staff file sorts after them.
    const newFiles = [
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
    ];
    expect(historyAfter.filter((row) => !newFiles.includes(String(row.name)))).toEqual(
      historyBefore,
    );
    expect(await checkRows()).toEqual(checksBefore);

    for (const reason of REASONS) {
      const before = await lastChangeId();
      await expect(insertCheck(reason)).resolves.toBeDefined();
      const changes = await changesAfter(before);
      expect(changes, reason).toEqual([
        {
          table_name: 'audit_chain_check',
          operation: 'INSERT',
          actor_role: 'system',
          reason,
        },
      ]);
    }

    expect(await sqlState(insertCheck('anchor_mismatch '))).toBe('23514');
    expect(await sqlState(insertCheck('Anchor_Mismatch'))).toBe('23514');

    const rights = await withAdmin(world, CENTRAL, async (c) => {
      const found: Record<string, boolean | undefined> = {};
      for (const right of [
        'SELECT',
        'INSERT',
        'UPDATE',
        'DELETE',
        'TRUNCATE',
        'REFERENCES',
        'TRIGGER',
      ]) {
        const r = await c.query<{ ok: boolean }>(
          "select has_table_privilege('prb_app', 'public.audit_chain_check', $1) as ok",
          [right],
        );
        found[right] = r.rows[0]?.ok;
      }
      return found;
    });
    expect(rights).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });
});
