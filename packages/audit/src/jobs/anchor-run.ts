// The run rows of the hourly anchor job (R1-65, owner answer Q3 of 2026-12-14). Each run writes 1
// row for each database and audit table to the central table audit_anchor_run, also for a failed
// run: 1 row run_failed without a database and a table when the run fails before the tables are
// known. The table is not a source of truth: the anchor objects in the write-once store are. No
// code of the chain check reads it.
//
// The rules:
// - All rows of a run go in 1 withAudit transaction on a new central pool, with 1 new run_id.
// - last_seq comes from the bigint of the anchor, never from the number of an entry (a seq above
//   2^53 would lose digits).
// - error_code is 1 fixed code, never an error message.
// - An error of the write gives 1 error line audit_anchor_run_record_failed with the name and the
//   code of the error only, and the function returns false. It never throws: the caller then
//   throws its own first error, or (after a good put) returns its entries.
// A log line holds no URL, no hash and no seq.
import { randomUUID } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { openDatabase, parseConnectionUrl } from '../connection.js';
import type { AuditTable } from '../hash.js';
import { withAudit } from '../with-audit.js';
import { errorFields } from './failures.js';
import type { AuditLogger } from './link.js';

export type AnchorRunStatus =
  'anchored' | 'skipped' | 'unavailable' | 'failed' | 'not_put' | 'run_failed';

export type AnchorRunErrorCode =
  | 'lock_timeout'
  | 'table_failed'
  | 'bucket_not_write_once'
  | 'storage_error'
  | 'central_failed'
  | 'anchor_invalid';

export interface AnchorRunRow {
  database: string | null; // null only for run_failed
  table: AuditTable | null; // null only for run_failed
  status: AnchorRunStatus;
  lastSeq: bigint | null; // the seq of the anchor; null: an empty anchor or no anchor
  errorCode: AnchorRunErrorCode | null;
}

const RUN_CONTEXT = {
  actorId: 'audit-anchor',
  actorRole: 'system',
  action: 'audit.anchor_run',
  ip: null,
} as const;

// The row of a run that failed before the tables were known.
export function runFailedRow(errorCode: AnchorRunErrorCode): AnchorRunRow {
  return { database: null, table: null, status: 'run_failed', lastSeq: null, errorCode };
}

// Writes all rows of the run in 1 withAudit transaction. True when the rows are written.
export async function recordAnchorRun(
  centralDatabaseUrl: string,
  logger: AuditLogger,
  runAt: Date,
  rows: readonly AnchorRunRow[],
): Promise<boolean> {
  const runId = randomUUID();
  let db: Kysely<unknown> | undefined;
  try {
    db = openDatabase<unknown>(parseConnectionUrl(centralDatabaseUrl), 1);
    await withAudit(db, RUN_CONTEXT, async (trx) => {
      for (const row of rows) {
        await sql`insert into public.audit_anchor_run (run_id, run_at, database_name, table_name,
            status, last_seq, error_code)
          values (${runId}::uuid, ${runAt.toISOString()}::timestamptz, ${row.database},
            ${row.table}, ${row.status},
            ${row.lastSeq === null ? null : row.lastSeq.toString()}::bigint,
            ${row.errorCode})`.execute(trx);
      }
    });
    return true;
  } catch (error) {
    logger.error(
      { event: 'audit_anchor_run_record_failed', ...errorFields(error) },
      'audit anchor run record failed',
    );
    return false;
  } finally {
    await db?.destroy().catch(() => undefined);
  }
}
