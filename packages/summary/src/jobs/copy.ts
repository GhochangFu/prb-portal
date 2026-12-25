// The copy job (design 6.4 rule 2 and 3). For each ready drive, in batches until a batch is empty:
// 1 drive transaction reads and locks the unprocessed outbox rows (an other run skips them),
// 1 central transaction writes the summary rows (a row changes only when its version is higher,
// or when the version is equal and a value differs: a repair), then the drive transaction marks
// the outbox rows. Each batch is audited in both databases.
// If the mark fails after the central commit, the next run reads the rows again and counts them
// as ignored: the copy is safe to repeat.
import {
  withAudit,
  type AuditContext,
  type AuditDatabaseRef,
  type AuditDatabases,
} from '@prb/audit';
import { withSpan } from '@prb/telemetry';
import type { Transaction } from 'kysely';
import { batchSizeOf, forEachDrive, onCentral, type SummaryJobDeps } from '../drives.js';
import { parseSummaryPayload, type SummaryPayload } from '../payload.js';
import {
  candidatesOfApplications,
  clearMovedPayloads,
  markOutboxRows,
  readOutboxBatch,
  upsertSummaryRows,
} from '../tables.js';

const JOB = 'summary-copy';

export interface SummaryCopyEntry {
  drive: string;
  status: 'copied' | 'skipped' | 'unavailable' | 'failed';
  processed: number; // the outbox rows that the run marked
  written: number; // the summary rows that the run inserted or updated
  ignored: number; // processed - written
}

// The internal signal of a batch with no row: the drive transaction rolls back (no audit row).
class EmptyBatch extends Error {
  constructor() {
    super('empty_batch');
    this.name = 'EmptyBatch';
  }
}

function context(action: string, drive: string): AuditContext {
  return {
    actorId: JOB,
    actorRole: 'system',
    ip: null,
    action,
    objectType: 'drive',
    objectId: drive,
  };
}

// For each application, the payload with the highest version (also a payload without a
// candidate: it removes the candidate from the summary row). The payloads are in the order of the
// outbox: of 2 payloads with the same version the later one counts (drive migration 0039 adds the
// payload of the last version again, with the edit count).
function latestPayloads(payloads: readonly SummaryPayload[]): SummaryPayload[] {
  const latest = new Map<number, SummaryPayload>();
  for (const payload of payloads) {
    const seen = latest.get(payload.applicationId);
    if (seen === undefined || payload.version >= seen.version) {
      latest.set(payload.applicationId, payload);
    }
  }
  return [...latest.values()];
}

// R1-23 (item plan L14): a draft payload (a negative id) never takes the candidate of an
// application. It is written with candidate_id null when (a) the batch has a payload of an
// application (a positive id) with the same candidate, or (b) a summary row of an application holds
// the candidate in the drive (an other run copied the application first: 2 runs read the outbox
// rows out of order with skip locked). The version of the draft payload is kept.
async function guardDraftPayloads(
  central: Transaction<unknown>,
  drive: string,
  payloads: readonly SummaryPayload[],
): Promise<SummaryPayload[]> {
  const drafts = payloads.filter((p) => p.applicationId < 0 && p.candidateId !== null);
  if (drafts.length === 0) return [...payloads];
  const taken = new Set(
    payloads.filter((p) => p.applicationId > 0 && p.candidateId !== null).map((p) => p.candidateId),
  );
  const held = await candidatesOfApplications(
    central,
    drive,
    drafts.map((p) => p.candidateId ?? ''),
  );
  return payloads.map((p) =>
    p.applicationId < 0 &&
    p.candidateId !== null &&
    (taken.has(p.candidateId) || held.has(p.candidateId))
      ? { ...p, candidateId: null }
      : p,
  );
}

// In the central transaction, first the guard of the draft payloads, then with 1 upsert for all
// payloads: first the upsert of the payloads
// without a candidate (they release their candidates; an application without a summary row gets
// 1 with candidate_id null, so the version of the release is kept), then the clear of the moved
// candidates (an other summary row that still holds a candidate of the batch loses it), then the
// upsert of the others. The deferred unique check of (candidate_id, drive_code) runs at the
// commit. Returns the count of the rows that were inserted or updated. The cleared rows are not
// in it: they are other applications, and their audit_change rows show them.
async function writeSummary(
  central: Transaction<unknown>,
  drive: string,
  batch: readonly SummaryPayload[],
): Promise<number> {
  const payloads = await guardDraftPayloads(central, drive, batch);
  const released = payloads.filter((payload) => payload.candidateId === null);
  const candidates = payloads.filter((payload) => payload.candidateId !== null);
  const updated = released.length === 0 ? 0 : await upsertSummaryRows(central, drive, released);
  if (candidates.length > 0) await clearMovedPayloads(central, drive, candidates);
  const upserted =
    candidates.length === 0 ? 0 : await upsertSummaryRows(central, drive, candidates);
  return updated + upserted;
}

// 1 batch in the drive transaction `trx`. Throws EmptyBatch when no row is unprocessed.
async function copyBatch(
  deps: SummaryJobDeps,
  databases: AuditDatabases,
  drive: string,
  trx: Transaction<unknown>,
): Promise<{ processed: number; written: number }> {
  const rows = await readOutboxBatch(trx, batchSizeOf(deps));
  if (rows.length === 0) throw new EmptyBatch();
  await deps.hooks?.afterDriveRead?.({ job: JOB, drive });
  const payloads = latestPayloads(rows.map((row) => parseSummaryPayload(row.payload)));
  const processed = rows.length;
  await deps.hooks?.beforeCentralWrite?.({ job: JOB, drive });
  const written = await onCentral(() =>
    withAudit(
      databases.central,
      context('summary.copy', drive),
      (central) => writeSummary(central, drive, payloads),
      {
        isolationLevel: 'read committed',
        newValue: (count) => ({ processed, written: count, ignored: processed - count }),
      },
    ),
  );
  await markOutboxRows(
    trx,
    rows.map((row) => row.id),
  );
  return { processed, written };
}

async function copyDrive(
  deps: SummaryJobDeps,
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  counts: SummaryCopyEntry,
): Promise<void> {
  const db = databases.open(ref);
  const drive = counts.drive;
  for (;;) {
    let batch: { processed: number; written: number };
    try {
      batch = await withAudit(
        db,
        context('summary.outbox_processed', drive),
        (trx) => copyBatch(deps, databases, drive, trx),
        { isolationLevel: 'read committed', newValue: (r) => ({ processed: r.processed }) },
      );
    } catch (error) {
      if (error instanceof EmptyBatch) return;
      throw error;
    }
    counts.processed += batch.processed;
    counts.written += batch.written;
    counts.ignored += batch.processed - batch.written;
  }
}

export async function runSummaryCopy(
  deps: SummaryJobDeps,
): Promise<{ entries: SummaryCopyEntry[] }> {
  const entry = (drive: string, status: SummaryCopyEntry['status']): SummaryCopyEntry => ({
    drive,
    status,
    processed: 0,
    written: 0,
    ignored: 0,
  });
  const entries = await forEachDrive<SummaryCopyEntry>({
    job: JOB,
    deps,
    skipped: (drive) => entry(drive, 'skipped'),
    start: (drive) => entry(drive, 'copied'),
    // 1 span for each drive (R1-40): the drive code and the counts, no value of a row.
    run: (databases, ref, counts) =>
      withSpan('summary.copy.drive', { 'prb.drive': counts.drive }, async (span) => {
        try {
          await copyDrive(deps, databases, ref, counts);
        } finally {
          span?.setAttributes({
            'prb.summary.processed': counts.processed,
            'prb.summary.written': counts.written,
          });
        }
      }),
  });
  return { entries };
}
