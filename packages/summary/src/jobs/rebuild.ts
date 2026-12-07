// The rebuild job (design 6.4 rule 5). It makes all summary rows again from the drive databases,
// at any time. For each selected ready drive, in batches of application id:
// 1. It reads the applications from the drive database (no transaction, no lock, no write).
// 2. 1 central transaction (audited, read committed) writes the summary rows. A summary row
//    changes when the drive row has a higher version, or the same version and 1 or more other
//    values (a false summary row). A lower version never replaces a higher version: the rebuild
//    is safe while the copy job runs. An application without a candidate is upserted too: its
//    summary row gets candidate_id null (a row is inserted when there is none). An other summary
//    row that still holds a candidate of the batch loses it (clearMovedCandidates). A row with
//    summary_version 0 is skipped.
// After the last batch of the drive it calculates the statistics of the drive again (actor
// summary-rebuild, no hooks, with the same pool of the drive). It does not mark an outbox row and deletes no summary row.
import {
  withAudit,
  type AuditContext,
  type AuditDatabaseRef,
  type AuditDatabases,
} from '@prb/audit';
import type { Transaction } from 'kysely';
import { batchSizeOf, forEachDrive, onCentral, type SummaryJobDeps } from '../drives.js';
import { SummaryError } from '../errors.js';
import { DRIVE_CODE_PATTERN } from '../job-data.js';
import {
  clearMovedCandidates,
  countNewerSummaryRows,
  readApplicationBatch,
  upsertSummaryValues,
  type ApplicationSummaryRow,
} from '../tables.js';
import { calculateDriveStatistics } from './statistics.js';

const JOB = 'summary-rebuild';

// The counts of a drive. read = written + unchanged + newer + skipped.
export interface SummaryRebuildEntry {
  drive: string;
  status: 'rebuilt' | 'skipped' | 'unavailable' | 'failed';
  read: number; // application rows read
  written: number; // summary rows inserted or updated
  unchanged: number; // the summary row was equal
  newer: number; // the summary row has a higher version: no write
  // No write: the row has summary_version 0 (not changed after the migration 0003). A row without
  // a candidate is not skipped: it is upserted.
  skipped: number;
}

type RebuildCounts = Omit<SummaryRebuildEntry, 'drive' | 'status'>;

function context(drive: string): AuditContext {
  return {
    actorId: JOB,
    actorRole: 'system',
    ip: null,
    action: 'summary.rebuild',
    objectType: 'drive',
    objectId: drive,
  };
}

// The writes of 1 batch in the central transaction, as in the copy, with 1 upsert for all rows
// with a version higher than 0. First the upsert of the rows without a candidate (they release
// their candidates; a row is inserted when there is none), then the clear of the moved
// candidates, then the upsert of the others. The deferred unique check of (candidate_id,
// drive_code) runs at the commit.
async function writeBatch(
  central: Transaction<unknown>,
  drive: string,
  rows: readonly ApplicationSummaryRow[],
): Promise<RebuildCounts> {
  const sent = rows.filter((row) => row.version !== '0');
  const released = sent.filter((row) => row.candidate_id === null);
  const candidates = sent.filter((row) => row.candidate_id !== null);
  const updated = released.length === 0 ? 0 : await upsertSummaryValues(central, drive, released);
  // The cleared rows are other applications: they are not in the counts of the batch. Their
  // audit_change rows show them.
  if (candidates.length > 0) await clearMovedCandidates(central, drive, candidates);
  const upserted =
    candidates.length === 0 ? 0 : await upsertSummaryValues(central, drive, candidates);
  const written = updated + upserted;
  const newer = sent.length === 0 ? 0 : await countNewerSummaryRows(central, drive, sent);
  return {
    read: rows.length,
    written,
    unchanged: sent.length - written - newer,
    newer,
    skipped: rows.length - sent.length,
  };
}

async function rebuildDrive(
  deps: SummaryJobDeps,
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  counts: SummaryRebuildEntry,
): Promise<void> {
  const db = databases.open(ref);
  const drive = counts.drive;
  const batchSize = batchSizeOf(deps);
  let lastId = '0';
  for (;;) {
    const rows = await readApplicationBatch(db, lastId, batchSize);
    const last = rows.at(-1);
    if (last === undefined) break;
    lastId = last.application_id;
    await deps.hooks?.afterDriveRead?.({ job: JOB, drive });
    await deps.hooks?.beforeCentralWrite?.({ job: JOB, drive });
    const batch = await onCentral(() =>
      withAudit(databases.central, context(drive), (central) => writeBatch(central, drive, rows), {
        isolationLevel: 'read committed',
        newValue: (c) => ({ ...c }),
      }),
    );
    counts.read += batch.read;
    counts.written += batch.written;
    counts.unchanged += batch.unchanged;
    counts.newer += batch.newer;
    counts.skipped += batch.skipped;
  }
  await calculateDriveStatistics(databases, ref, { actorId: JOB, driveDb: db });
}

// With driveCode: only that drive. A code that does not match DRIVE_CODE_PATTERN gives
// SummaryError('invalid_drive_code') before any connection. A code with no row in drive_database
// gives drive_not_found, a drive that is not ready drive_not_ready, before any write.
export async function runSummaryRebuild(
  deps: SummaryJobDeps,
  options: { driveCode?: string } = {},
): Promise<{ entries: SummaryRebuildEntry[] }> {
  const only = options.driveCode;
  if (only !== undefined && !DRIVE_CODE_PATTERN.test(only)) {
    throw new SummaryError('invalid_drive_code');
  }
  const entry = (drive: string, status: SummaryRebuildEntry['status']): SummaryRebuildEntry => ({
    drive,
    status,
    read: 0,
    written: 0,
    unchanged: 0,
    newer: 0,
    skipped: 0,
  });
  const entries = await forEachDrive<SummaryRebuildEntry>({
    job: JOB,
    deps,
    ...(only === undefined ? {} : { only }),
    skipped: (drive) => entry(drive, 'skipped'),
    start: (drive) => entry(drive, 'rebuilt'),
    run: (databases, ref, counts) => rebuildDrive(deps, databases, ref, counts),
  });
  return { entries };
}
