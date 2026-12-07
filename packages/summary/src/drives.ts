// The loop over the drives that the 3 summary jobs share (design 6.4). The pools of a run are
// those of openAuditDatabases: the central pool and 1 pool for each drive, each of 2 connections,
// all closed at the end of the run, also on an error.
//
// - A drive that is not ready: the entry of skipped(), no log line.
// - A drive that does not answer: status 'unavailable', 1 error line, and the run continues.
// - Each other error of a drive (also a SQL error of the central write of that drive): status
//   'failed', 1 error line with the name and the code of the error, and the run continues.
// - The central database does not answer, or the read of drive_database fails: the run throws
//   that error at once.
// - At the end: 1 info line with the sums of the counts and the counts of the entries that are
//   skipped, unavailable and failed. Then SummaryJobError('drives_failed') if an entry is failed.
// A log line and an entry hold the drive code and counts only: no URL, no value of an application.
import {
  errorFields,
  isUnavailable,
  openAuditDatabases,
  type AuditDatabaseRef,
  type AuditDatabases,
  type AuditLogger,
} from '@prb/audit';
import { SummaryError, SummaryJobError } from './errors.js';

export type SummaryJobName = 'summary-copy' | 'drive-statistics' | 'summary-rebuild';

export interface SummaryHooks {
  // Test option. Each hook can wait for a test signal.
  afterDriveRead?(info: { job: SummaryJobName; drive: string }): Promise<void>;
  beforeCentralWrite?(info: { job: SummaryJobName; drive: string }): Promise<void>;
}

export interface SummaryJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  batchSize?: number; // default 1000; not an integer from 1 to 10000: SummaryError('invalid_batch_size')
  hooks?: SummaryHooks;
}

const DEFAULT_BATCH_SIZE = 1000;
const MAX_BATCH_SIZE = 10000;

const RUN_EVENTS: Record<SummaryJobName, string> = {
  'summary-copy': 'summary_copy_run',
  'drive-statistics': 'drive_statistics_run',
  'summary-rebuild': 'summary_rebuild_run',
};

// The batch size of the deps. It needs no connection.
export function batchSizeOf(deps: SummaryJobDeps): number {
  const size = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  if (!Number.isInteger(size) || size < 1 || size > MAX_BATCH_SIZE) {
    throw new SummaryError('invalid_batch_size');
  }
  return size;
}

// An error of the central database that does not answer. forEachDrive throws the original error.
class CentralUnavailable extends Error {
  readonly original: unknown;

  constructor(original: unknown) {
    super('central_unavailable');
    this.name = 'CentralUnavailable';
    this.original = original;
  }
}

// Runs a step on the central database. If the central database does not answer, the run stops.
export async function onCentral<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isUnavailable(error)) throw new CentralUnavailable(error);
    throw error;
  }
}

// The sum of each count field (a number) of the entries.
function sums(entries: readonly object[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const entry of entries) {
    for (const [key, value] of Object.entries(entry)) {
      if (typeof value === 'number') result[key] = (result[key] ?? 0) + value;
    }
  }
  return result;
}

interface ForEachDriveOptions<E extends { drive: string; status: string }> {
  job: SummaryJobName;
  deps: SummaryJobDeps;
  only?: string; // 1 drive code
  skipped(drive: string): E;
  // Fills `counts` while the drive runs, for an entry after an error.
  run(databases: AuditDatabases, ref: AuditDatabaseRef, counts: E): Promise<void>;
  start(drive: string): E; // the entry with all counts 0 and the status of success
}

// The drives of the run, in "C" order of drive_code. With `only`: that drive, which must exist
// and be ready.
async function drivesOf(databases: AuditDatabases, only?: string): Promise<AuditDatabaseRef[]> {
  const drives = (await databases.list()).filter((ref) => ref.driveCode !== null);
  if (only === undefined) return drives;
  const ref = drives.find((d) => d.driveCode === only);
  if (ref === undefined) throw new SummaryError('drive_not_found');
  if (ref.state !== 'ready') throw new SummaryError('drive_not_ready');
  return [ref];
}

async function runDrives<E extends { drive: string; status: string }>(
  options: ForEachDriveOptions<E>,
  databases: AuditDatabases,
): Promise<E[]> {
  const { job, deps } = options;
  const entries: E[] = [];
  for (const ref of await drivesOf(databases, options.only)) {
    const drive = ref.driveCode ?? '';
    if (ref.state !== 'ready') {
      entries.push(options.skipped(drive));
      continue;
    }
    const entry = options.start(drive);
    entries.push(entry);
    try {
      await options.run(databases, ref, entry);
    } catch (error) {
      if (error instanceof CentralUnavailable) throw error.original;
      if (isUnavailable(error)) {
        deps.logger.error(
          { event: 'summary_drive_unavailable', job, drive },
          'summary drive unavailable',
        );
        Object.assign(entry, { status: 'unavailable' });
      } else {
        deps.logger.error(
          { event: 'summary_drive_failed', job, drive, ...errorFields(error) },
          'summary drive failed',
        );
        Object.assign(entry, { status: 'failed' });
      }
    }
  }
  return entries;
}

export async function forEachDrive<E extends { drive: string; status: string }>(
  options: ForEachDriveOptions<E>,
): Promise<E[]> {
  const { job, deps } = options;
  batchSizeOf(deps);
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let entries: E[];
  try {
    entries = await runDrives(options, databases);
  } catch (error) {
    // An error of the close does not hide the error of the run.
    await databases.close().catch(() => undefined);
    throw error;
  }
  await databases.close();
  const count = (status: string): number => entries.filter((e) => e.status === status).length;
  deps.logger.info(
    {
      event: RUN_EVENTS[job],
      ...sums(entries),
      drivesSkipped: count('skipped'),
      drivesUnavailable: count('unavailable'),
      drivesFailed: count('failed'),
    },
    `${job} run`,
  );
  if (count('failed') > 0) throw new SummaryJobError('drives_failed');
  return entries;
}
