// The chain check job (design 14.3): checkAuditChain for both audit tables of prb_central and of
// each ready drive, with the write-once copies of the store when the job has one. A drive that is
// not ready has no entry. A table of a drive that does not answer gets an 'unavailable' entry, and
// the drive gets 1 error log line; the run goes on. Any other error, a storage error and an error
// of the central database make the run fail: BullMQ tries again. Then
// 1 audit_chain_check row for each entry, all in 1 withAudit on the central database, and 1 info
// line. A log line holds no value of a row and no URL.
import { sql } from 'kysely';
import { checkAuditChain, type ChainCheckResult } from '../chain-check.js';
import { isUnavailable } from '../connection.js';
import { openAuditDatabases, type AuditDatabaseRef, type AuditDatabases } from '../databases.js';
import type { AuditTable } from '../hash.js';
import { isStorageError, type AuditStore } from '../store.js';
import { withAudit } from '../with-audit.js';
import type { AuditJobDeps, AuditLogger } from './link.js';

export interface AuditChainCheckEntry extends Omit<ChainCheckResult, 'status'> {
  database: string;
  table: AuditTable;
  status: 'ok' | 'broken' | 'unavailable';
}

const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];

export type AuditChainCheckDeps = AuditJobDeps & {
  unlinkedMaxAgeMinutes: number;
  store?: AuditStore; // the write-once copies to compare with
};

const CHECK_CONTEXT = {
  actorId: 'audit-chain-check',
  actorRole: 'system',
  action: 'audit.chain_check',
  ip: null,
} as const;

function unavailableEntry(database: string, table: AuditTable): AuditChainCheckEntry {
  return {
    database,
    table,
    status: 'unavailable',
    checkedRows: 0,
    lastSeq: null,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
  };
}

// The error log line of a broken entry: only the names, the seq and the reason.
function logBroken(logger: AuditLogger, entry: AuditChainCheckEntry): void {
  const { database, table } = entry;
  if (entry.reason === 'unlinked_row_too_old') {
    logger.error(
      { event: 'audit_unlinked_too_old', database, table, id: entry.oldestUnlinkedId },
      'audit unlinked row too old',
    );
    return;
  }
  logger.error(
    {
      event: 'audit_chain_broken',
      database,
      table,
      seq: entry.firstBrokenSeq,
      reason: entry.reason,
      ...(entry.reason === 'trigger_missing' ? { triggerTable: entry.triggerTable } : {}),
    },
    'audit chain broken',
  );
}

// Both tables of one database. Each table is checked on its own: an unavailable table does not
// hide the result of the other table. The drive gets at most 1 unavailable log line.
async function checkDatabase(
  url: string,
  ref: AuditDatabaseRef,
  options: { logger: AuditLogger; unlinkedMaxAgeMinutes: number; store?: AuditStore },
): Promise<AuditChainCheckEntry[]> {
  const entries: AuditChainCheckEntry[] = [];
  let logged = false;
  for (const table of TABLES) {
    let entry: AuditChainCheckEntry;
    try {
      const result = await checkAuditChain({
        url,
        database: ref.database,
        table,
        unlinkedMaxAgeMinutes: options.unlinkedMaxAgeMinutes,
        ...(options.store === undefined ? {} : { store: options.store }),
      });
      entry = { ...result, database: ref.database, table };
    } catch (error) {
      // A storage error can have a network code: it is not a drive that does not answer.
      if (ref.driveCode === null || isStorageError(error) || !isUnavailable(error)) throw error;
      if (!logged) {
        options.logger.error(
          { event: 'audit_database_unavailable', database: ref.database, drive: ref.driveCode },
          'audit database unavailable',
        );
        logged = true;
      }
      entry = unavailableEntry(ref.database, table);
    }
    if (entry.status === 'broken') logBroken(options.logger, entry);
    entries.push(entry);
  }
  return entries;
}

// 1 row for each entry, in 1 transaction with the context of the job. One fixed statement; each
// value is a parameter.
async function writeResults(
  databases: AuditDatabases,
  entries: readonly AuditChainCheckEntry[],
): Promise<void> {
  await withAudit(databases.central, CHECK_CONTEXT, async (trx) => {
    for (const entry of entries) {
      await sql`insert into public.audit_chain_check (database_name, table_name, status,
          checked_rows, last_seq, first_broken_seq, reason)
        values (${entry.database}, ${entry.table}, ${entry.status}, ${entry.checkedRows},
          ${entry.lastSeq}, ${entry.firstBrokenSeq}, ${entry.reason})`.execute(trx);
    }
  });
}

async function checkAll(
  databases: AuditDatabases,
  deps: AuditChainCheckDeps,
): Promise<AuditChainCheckEntry[]> {
  const entries: AuditChainCheckEntry[] = [];
  for (const ref of await databases.list()) {
    if (ref.state !== 'ready') continue;
    entries.push(...(await checkDatabase(deps.centralDatabaseUrl, ref, deps)));
  }
  await writeResults(databases, entries);
  return entries;
}

// Each pool of the run is closed, also on an error. An error of the close does not hide the error
// of the run.
export async function runAuditChainCheck(
  deps: AuditChainCheckDeps,
): Promise<{ entries: AuditChainCheckEntry[] }> {
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let entries: AuditChainCheckEntry[];
  try {
    entries = await checkAll(databases, deps);
  } catch (error) {
    await databases.close().catch(() => undefined);
    throw error;
  }
  await databases.close();
  const count = (status: AuditChainCheckEntry['status']): number =>
    entries.filter((entry) => entry.status === status).length;
  deps.logger.info(
    {
      event: 'audit_chain_check_run',
      ok: count('ok'),
      broken: count('broken'),
      unavailable: count('unavailable'),
    },
    'audit chain check run',
  );
  return { entries };
}
