// The chain check job (design 14.3): checkAuditChain for both audit tables of prb_central and of
// each ready drive, with the write-once copies of the store when the job has one. A drive that is
// not ready has no entry. A table of a drive that does not answer gets an 'unavailable' entry, and
// the drive gets 1 error log line; the run goes on. Any other error of a table of a drive gives
// that entry the status 'failed' and 1 audit_table_failed line; the run goes on (finding I1). A
// storage error and an error of the central database make the run fail: BullMQ tries again. Then
// 1 audit_chain_check row for each entry that is not failed, all in 1 withAudit on the central
// database, and 1 info line. The run does not throw for a failed entry, and not for an error of
// the close after the rows are written: a retry would write the rows again. A log line holds no
// value of a row and no URL. With a store, the run reads the anchors of the hourly anchor job 1
// time, before each chain walk of the run, and gives them to the check of each table. The time of
// that read (`now`, else the database time of prb_central, taken just before the listing) is the
// time of the 2-hour rule of anchor_missing for each table. After the ready databases, each
// database of an anchor that is not a ready database (owner answer Q4) gets 1 broken entry
// anchor_orphan (the table: the first audit table with an anchor of it, of any kind) with 1
// audit_chain_broken line and 1 row. A ready database that does not answer is not an orphan.
// R1-43: with a store and `windowDays`, the run reads only the anchors of the window and the
// summaries of its start day (readWindowAnchors), 1 time, and each check of the run is windowed:
// the orphan rule then uses the anchors of the window. Each row gets first_checked_seq (null for
// a check without the window). A storage error of a summary makes the run fail.
import { sql } from 'kysely';
import { readWindowAnchors } from '../anchor-window.js';
import { readAnchors, type AnchorSet } from '../anchors.js';
import {
  checkAuditChain,
  checkTime,
  type ChainCheckResult,
  type ChainReason,
} from '../chain-check.js';
import { isUnavailable } from '../connection.js';
import { openAuditDatabases, type AuditDatabaseRef, type AuditDatabases } from '../databases.js';
import type { AuditTable } from '../hash.js';
import { isStorageError, type AuditStore } from '../store.js';
import { withAudit } from '../with-audit.js';
import { errorFields, logTableFailed } from './failures.js';
import type { AuditJobDeps, AuditLogger } from './link.js';

export interface AuditChainCheckEntry extends Omit<ChainCheckResult, 'status'> {
  database: string;
  table: AuditTable;
  status: 'ok' | 'broken' | 'unavailable' | 'failed';
}

const TABLES = ['audit_event', 'audit_change'] as const satisfies readonly AuditTable[];

export type AuditChainCheckDeps = AuditJobDeps & {
  unlinkedMaxAgeMinutes: number;
  store?: AuditStore; // the write-once copies to compare with
  windowDays?: number; // R1-43: with a store, the windowed check; none: the check of R1-41
};

const CHECK_CONTEXT = {
  actorId: 'audit-chain-check',
  actorRole: 'system',
  action: 'audit.chain_check',
  ip: null,
} as const;

function emptyEntry(
  database: string,
  table: AuditTable,
  status: 'unavailable' | 'failed' | 'broken',
  reason: ChainReason | null = null,
): AuditChainCheckEntry {
  return {
    database,
    table,
    status,
    checkedRows: 0,
    lastSeq: null,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason,
    triggerTable: null,
  };
}

// 1 anchor_orphan entry for each database of an anchor that is not a ready database.
function orphanEntries(
  anchors: AnchorSet,
  ready: ReadonlySet<string>,
  logger: AuditLogger,
): AuditChainCheckEntry[] {
  const entries: AuditChainCheckEntry[] = [];
  for (const database of anchors.databases()) {
    if (ready.has(database)) continue;
    const has = (name: AuditTable): boolean => {
      const found = anchors.forTable(database, name);
      return found.newestAt !== null || found.newestEmptyAt !== null;
    };
    const table = TABLES.find(has) ?? TABLES[0];
    const entry = emptyEntry(database, table, 'broken', 'anchor_orphan');
    logBroken(logger, entry);
    entries.push(entry);
  }
  return entries;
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
  options: AuditChainCheckDeps,
  anchors: AnchorSet | undefined,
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
        ...(anchors === undefined ? {} : { anchors }),
        ...(options.now === undefined ? {} : { now: options.now }),
      });
      entry = { ...result, database: ref.database, table };
    } catch (error) {
      // A storage error can have a network code: it is not a drive that does not answer.
      if (ref.driveCode === null || isStorageError(error)) throw error;
      if (isUnavailable(error)) {
        if (!logged) {
          options.logger.error(
            { event: 'audit_database_unavailable', database: ref.database, drive: ref.driveCode },
            'audit database unavailable',
          );
          logged = true;
        }
        entry = emptyEntry(ref.database, table, 'unavailable');
      } else {
        logTableFailed(options.logger, ref.database, table, error);
        entry = emptyEntry(ref.database, table, 'failed');
      }
    }
    if (entry.status === 'broken') logBroken(options.logger, entry);
    entries.push(entry);
  }
  return entries;
}

// 1 row for each entry that is not failed, in 1 transaction with the context of the job. One
// fixed statement; each value is a parameter.
async function writeResults(
  databases: AuditDatabases,
  entries: readonly AuditChainCheckEntry[],
): Promise<void> {
  await withAudit(databases.central, CHECK_CONTEXT, async (trx) => {
    for (const entry of entries) {
      if (entry.status === 'failed') continue;
      await sql`insert into public.audit_chain_check (database_name, table_name, status,
          checked_rows, last_seq, first_broken_seq, reason, first_checked_seq)
        values (${entry.database}, ${entry.table}, ${entry.status}, ${entry.checkedRows},
          ${entry.lastSeq}, ${entry.firstBrokenSeq}, ${entry.reason},
          ${entry.firstCheckedSeq ?? null})`.execute(trx);
    }
  });
}

async function checkAll(
  databases: AuditDatabases,
  deps: AuditChainCheckDeps,
): Promise<AuditChainCheckEntry[]> {
  const entries: AuditChainCheckEntry[] = [];
  const { store, windowDays } = deps;
  let anchors: AnchorSet | undefined;
  if (store !== undefined) {
    const readAt = await checkTime(databases.central, deps.now);
    anchors =
      windowDays === undefined
        ? await readAnchors(store, readAt)
        : await readWindowAnchors(store, readAt, windowDays);
  }
  const ready = new Set<string>();
  for (const ref of await databases.list()) {
    if (ref.state !== 'ready') continue;
    ready.add(ref.database);
    entries.push(...(await checkDatabase(deps.centralDatabaseUrl, ref, deps, anchors)));
  }
  if (anchors !== undefined) entries.push(...orphanEntries(anchors, ready, deps.logger));
  await writeResults(databases, entries);
  return entries;
}

// Each pool of the run is closed, also on an error. An error of the close does not hide the error
// of the run. After the rows are written, an error of the close is logged (name and code only),
// not thrown.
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
  try {
    await databases.close();
  } catch (error) {
    deps.logger.error({ event: 'audit_close_failed', ...errorFields(error) }, 'audit close failed');
  }
  const count = (status: AuditChainCheckEntry['status']): number =>
    entries.filter((entry) => entry.status === status).length;
  deps.logger.info(
    {
      event: 'audit_chain_check_run',
      ok: count('ok'),
      broken: count('broken'),
      unavailable: count('unavailable'),
      failed: count('failed'),
    },
    'audit chain check run',
  );
  return { entries };
}
