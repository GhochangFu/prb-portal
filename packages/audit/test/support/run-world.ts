// A test support file (not a test): the run rows of the R1-65 test cases. The audit world of
// packages/audit/test stands for the world W of the test-case file: drive_a for kpsi26, drive_b for
// wbpc26 (plan change of TC-R1-65-01 to 16). The rows of audit_anchor_run are read and written as
// the superuser.
import { CTX1, withAdmin, type AuditWorld } from '@prb/test-world';
import { CENTRAL, DRIVE_A, DRIVE_B } from './audit-reset.js';

// The run clocks of the test-case file (IST).
export const R1 = '2026-12-17T10:05:00+05:30';
export const R2 = '2026-12-17T11:05:00+05:30';
export const R3 = '2026-12-17T12:05:00+05:30';
export const R1_UTC = '2026-12-17T04:35:00.000Z';

export interface RunRow {
  id: string;
  run_id: string;
  run_at: string; // ISO text in UTC
  database_name: string | null;
  table_name: string | null;
  status: string;
  last_seq: string | null; // the digits of the bigint
  error_code: string | null;
}

export type SeedRunRow = Partial<Omit<RunRow, 'id'>> & { status: string };

// The 6 rows of TC-R1-65-01 as (database, table, status, last_seq).
export const L0_ROWS: readonly [string, string, string, string][] = [
  [CENTRAL, 'audit_event', 'anchored', '5'],
  [CENTRAL, 'audit_change', 'anchored', '7'],
  [DRIVE_A, 'audit_event', 'anchored', '3'],
  [DRIVE_A, 'audit_change', 'anchored', '20'],
  [DRIVE_B, 'audit_event', 'anchored', '2'],
  [DRIVE_B, 'audit_change', 'anchored', '4'],
];

// All rows of audit_anchor_run as admin, in id order.
export async function runRows(world: AuditWorld): Promise<RunRow[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<RunRow>(
      'select id::text as id, run_id::text as run_id, pg_catalog.to_char(run_at at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') as run_at, database_name, table_name, status, last_seq::text as last_seq, error_code from audit_anchor_run order by id',
    );
    return result.rows;
  });
}

// seedRun of the test-case file: inserts the rows as the superuser with the audit context of the
// test actor (the triggers run). A value that is not named is null; run_id is 1 new value for the
// call when it is not named, run_at is R1 when it is not named.
export async function seedRun(world: AuditWorld, rows: readonly SeedRunRow[]): Promise<void> {
  await withAdmin(world, CENTRAL, async (admin) => {
    await admin.query('begin');
    try {
      await admin.query(
        "select pg_catalog.set_config('prb.actor_id', $1, true), pg_catalog.set_config('prb.actor_role', $2, true), pg_catalog.set_config('prb.ip', $3, true)",
        [CTX1.actorId, CTX1.actorRole, CTX1.ip],
      );
      const id = await admin.query<{ id: string }>('select gen_random_uuid()::text as id');
      const runId = id.rows[0]?.id ?? '';
      for (const row of rows) {
        await admin.query(
          'insert into audit_anchor_run (run_id, run_at, database_name, table_name, status, last_seq, error_code) values ($1::uuid, $2::timestamptz, $3, $4, $5, $6::bigint, $7)',
          [
            row.run_id ?? runId,
            row.run_at ?? R1,
            row.database_name ?? null,
            row.table_name ?? null,
            row.status,
            row.last_seq ?? null,
            row.error_code ?? null,
          ],
        );
      }
      await admin.query('commit');
    } catch (error) {
      await admin.query('rollback').catch(() => undefined);
      throw error;
    }
  });
}

// The 6 rows of TC-R1-65-01 for seedRun.
export function l0SeedRows(runAt = R1): SeedRunRow[] {
  return L0_ROWS.map(([database_name, table_name, status, last_seq]) => ({
    database_name,
    table_name,
    status,
    last_seq,
    run_at: runAt,
  }));
}
