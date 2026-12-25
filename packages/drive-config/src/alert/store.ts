// The store of the alerts to the super admins (R1-108, owner answer Q8). The triggers of 0038 write
// 1 row for each active super admin when a version is recorded and when a version becomes live. The
// worker reads the rows that wait and marks each one after it added the message. The ID of a row is
// the job ID of its message.
import { withAuditContext } from '@prb/audit';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Db } from '../publish/types.js';

/** The purpose of the messages in the notification log. */
export const ALERT_PURPOSE = 'drive_config_alert';

/** 1 alert that waits. `staffId`: the person who gets the message. */
export interface PendingAlert {
  id: string;
  kind: 'recorded' | 'published';
  driveCode: string;
  version: number;
  staffId: string;
  createdAt: Date;
}

/** The alerts with no mark, the oldest first, at most `limit`. */
export async function pendingAlerts(db: Db, limit: number): Promise<PendingAlert[]> {
  const result = await sql<PendingAlert>`select id::text as "id", kind as "kind",
      drive_code as "driveCode", version as "version", staff_id::text as "staffId",
      created_at as "createdAt"
    from public.drive_config_alert where processed_at is null
    order by created_at, id limit ${limit}::int`.execute(db);
  return result.rows;
}

/**
 * Marks the alerts as processed. A row that another run marked stays as it is: the guard of the
 * table refuses a second mark.
 */
export async function markAlerts<DB>(db: Kysely<DB>, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await withAuditContext(
    db,
    { actorId: null, actorRole: 'system', ip: null },
    (trx) =>
      sql`update public.drive_config_alert set processed_at = now()
        where id = any(${[...ids]}::uuid[]) and processed_at is null`.execute(trx),
    { isolationLevel: 'read committed' },
  );
}
