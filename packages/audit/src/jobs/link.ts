// The link job (design 14.3, owner answer Q5): audit_link for both audit tables of prb_central and
// of each ready drive. A drive that is not ready is skipped. A drive that does not answer gets
// 'unavailable' entries and 1 error log line, and the run goes on. Any other error of a table of a
// drive gives that table a 'failed' entry and 1 error line (audit_table_failed), and the run goes
// on; at its end, after the info line, the run throws AuditJobError('tables_failed'): BullMQ tries
// again (the link is idempotent). An error of the central database makes the run fail at once. A
// log line holds no URL.
import { sql, type Kysely } from 'kysely';
import { isUnavailable } from '../connection.js';
import { openAuditDatabases, type AuditDatabaseRef, type AuditDatabases } from '../databases.js';
import { AuditJobError } from '../errors.js';
import type { AuditTable } from '../hash.js';
import { logTableFailed } from './failures.js';

export interface AuditLogger {
  info(fields: object, message?: string): void;
  error(fields: object, message?: string): void;
}

export interface AuditJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  now?: () => Date;
}

export interface AuditLinkEntry {
  database: string;
  table: AuditTable;
  status: 'linked' | 'skipped' | 'unavailable' | 'failed';
  linked?: number;
}

const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];

// One audit_link call in its own short transaction. audit_link accepts only read committed, so
// the level is set here, whatever the default of the database or the login is. One fixed
// statement for each table.
async function linkTable(db: Kysely<unknown>, table: AuditTable): Promise<number> {
  return db
    .transaction()
    .setIsolationLevel('read committed')
    .execute(async (trx) => {
      const result =
        table === 'audit_event'
          ? await sql<{ n: string }>`select public.audit_link('audit_event')::text as n`.execute(
              trx,
            )
          : await sql<{ n: string }>`select public.audit_link('audit_change')::text as n`.execute(
              trx,
            );
      return Number(result.rows[0]?.n);
    });
}

// Both tables of one database. An error of prb_central makes the run fail. For a drive: after an
// error of unavailability, each later table of the drive is 'unavailable' too (1 error line for the
// drive); each other error gives the table a 'failed' entry and 1 error line.
async function linkDatabase(
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  logger: AuditLogger,
): Promise<AuditLinkEntry[]> {
  const db = ref.driveCode === null ? databases.central : databases.open(ref);
  const { database } = ref;
  const entries: AuditLinkEntry[] = [];
  let down = false;
  for (const table of TABLES) {
    if (down) {
      entries.push({ database, table, status: 'unavailable' });
      continue;
    }
    try {
      const linked = await linkTable(db, table);
      entries.push({ database, table, status: 'linked', linked });
    } catch (error) {
      if (ref.driveCode === null) throw error;
      if (isUnavailable(error)) {
        logger.error(
          { event: 'audit_database_unavailable', database, drive: ref.driveCode },
          'audit database unavailable',
        );
        down = true;
        entries.push({ database, table, status: 'unavailable' });
      } else {
        logTableFailed(logger, database, table, error);
        entries.push({ database, table, status: 'failed' });
      }
    }
  }
  return entries;
}

async function linkAll(databases: AuditDatabases, logger: AuditLogger): Promise<AuditLinkEntry[]> {
  const entries: AuditLinkEntry[] = [];
  for (const ref of await databases.list()) {
    if (ref.state !== 'ready') {
      entries.push(
        ...TABLES.map((table) => ({ database: ref.database, table, status: 'skipped' as const })),
      );
      continue;
    }
    entries.push(...(await linkDatabase(databases, ref, logger)));
  }
  return entries;
}

// Each pool of the run is closed, also on an error. An error of the close does not hide the error
// of the run.
export async function runAuditLink(deps: AuditJobDeps): Promise<{ entries: AuditLinkEntry[] }> {
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let entries: AuditLinkEntry[];
  try {
    entries = await linkAll(databases, deps.logger);
  } catch (error) {
    await databases.close().catch(() => undefined);
    throw error;
  }
  await databases.close();
  const count = (status: AuditLinkEntry['status']): number =>
    entries.filter((entry) => entry.status === status).length;
  // linked: the sum of the linked rows; skipped, unavailable and failed: counts of entries.
  deps.logger.info(
    {
      event: 'audit_link_run',
      linked: entries.reduce((sum, entry) => sum + (entry.linked ?? 0), 0),
      skipped: count('skipped'),
      unavailable: count('unavailable'),
      failed: count('failed'),
    },
    'audit link run',
  );
  if (count('failed') > 0) throw new AuditJobError('tables_failed');
  return { entries };
}
