// The drive statistics job (design 6.4 rule 4). Each minute it calculates again the counts of the
// applications of each ready drive by stage, state, category, gender, district and post. No
// trigger updates a counter for each row: a candidate never waits for a counter at the peak.
//
// For each drive, 1 central transaction (audited, read committed):
// 1. The lock of the statistics of the drive: 2 runs of the same drive write one after the other.
// 2. The groups of the drive, read in 1 repeatable read, read-only transaction of the drive (1
//    snapshot). The drive gets no audit row: the job does not write to it.
// 3. Only the changed groups are written: delete the rows that have no group, update the rows
//    whose count differs, insert the groups that have no row. Then the run row of the drive.
// An error of the drive read rolls back the central transaction: the old rows stay.
import {
  withAudit,
  type AuditContext,
  type AuditDatabaseRef,
  type AuditDatabases,
} from '@prb/audit';
import type { Kysely, Transaction } from 'kysely';
import {
  forEachDrive,
  onCentral,
  type SummaryHooks,
  type SummaryJobDeps,
  type SummaryJobName,
} from '../drives.js';
import {
  deleteStatisticRows,
  insertStatisticRows,
  lockDriveStatistics,
  readDriveGroups,
  updateStatisticRows,
  upsertStatisticRun,
  type StatisticGroup,
} from '../tables.js';

const JOB = 'drive-statistics';

export interface DriveStatisticsEntry {
  drive: string;
  status: 'calculated' | 'skipped' | 'unavailable' | 'failed';
  applications: number; // the applications of the drive
  groups: number; // the groups of the drive
  inserted: number; // the rows of drive_statistic that the run inserted
  updated: number; // the rows whose application_count the run changed
  deleted: number; // the rows that the run deleted
}

type StatisticCounts = Omit<DriveStatisticsEntry, 'drive' | 'status'>;

// An error of the drive read in the central transaction. The caller gets the original error: a
// drive that does not answer is not a central database that does not answer.
class DriveReadFailure extends Error {
  readonly original: unknown;

  constructor(original: unknown) {
    super('drive_read_failed');
    this.name = 'DriveReadFailure';
    this.original = original;
  }
}

// The groups of the drive from 1 snapshot. hooks.afterDriveRead runs in the read transaction.
function readGroups(
  db: Kysely<unknown>,
  job: SummaryJobName,
  drive: string,
  hooks: SummaryHooks | undefined,
): Promise<StatisticGroup[]> {
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .setAccessMode('read only')
    .execute(async (trx) => {
      const groups = await readDriveGroups(trx);
      await hooks?.afterDriveRead?.({ job, drive });
      return groups;
    });
}

// The 4 writes of step 3 in the central transaction.
async function writeStatistics(
  central: Transaction<unknown>,
  drive: string,
  groups: readonly StatisticGroup[],
): Promise<StatisticCounts> {
  const rows = JSON.stringify(groups);
  const deleted = await deleteStatisticRows(central, drive, rows);
  const updated = await updateStatisticRows(central, drive, rows);
  const inserted = await insertStatisticRows(central, drive, rows);
  const applications = groups.reduce((sum, group) => sum + group.application_count, 0);
  await upsertStatisticRun(central, drive, applications, groups.length);
  return { applications, groups: groups.length, inserted, updated, deleted };
}

// The statistics of 1 drive. The rebuild uses it too, with its own actor and without hooks.
// options.driveDb: a pool of the drive that is already open (the rebuild gives its pool). Without
// it, the function opens the pool of ref.
export async function calculateDriveStatistics(
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  options: { actorId: SummaryJobName; hooks?: SummaryHooks; driveDb?: Kysely<unknown> },
): Promise<StatisticCounts> {
  const drive = ref.driveCode ?? '';
  const context: AuditContext = {
    actorId: options.actorId,
    actorRole: 'system',
    ip: null,
    action: 'drive_statistics.calculate',
    objectType: 'drive',
    objectId: drive,
  };
  try {
    return await onCentral(() =>
      withAudit(
        databases.central,
        context,
        async (central) => {
          await lockDriveStatistics(central, drive);
          let groups: StatisticGroup[];
          try {
            const db = options.driveDb ?? databases.open(ref);
            groups = await readGroups(db, options.actorId, drive, options.hooks);
          } catch (error) {
            throw new DriveReadFailure(error);
          }
          return writeStatistics(central, drive, groups);
        },
        { isolationLevel: 'read committed', newValue: (counts) => ({ ...counts }) },
      ),
    );
  } catch (error) {
    if (error instanceof DriveReadFailure) throw error.original;
    throw error;
  }
}

export async function runDriveStatistics(
  deps: SummaryJobDeps,
): Promise<{ entries: DriveStatisticsEntry[] }> {
  const entry = (drive: string, status: DriveStatisticsEntry['status']): DriveStatisticsEntry => ({
    drive,
    status,
    applications: 0,
    groups: 0,
    inserted: 0,
    updated: 0,
    deleted: 0,
  });
  const entries = await forEachDrive<DriveStatisticsEntry>({
    job: JOB,
    deps,
    skipped: (drive) => entry(drive, 'skipped'),
    start: (drive) => entry(drive, 'calculated'),
    async run(databases, ref, counts) {
      const result = await calculateDriveStatistics(databases, ref, {
        actorId: JOB,
        ...(deps.hooks === undefined ? {} : { hooks: deps.hooks }),
      });
      Object.assign(counts, result);
    },
  });
  return { entries };
}
