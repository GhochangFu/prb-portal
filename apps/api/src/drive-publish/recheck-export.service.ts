// Route 12 of the configuration publish (R1-55, lead decisions D1 to D7): the CSV download of 1
// full list of the newest re-check list of a version. The input checks, in this order: the query
// (the controller: only the key `list`, not repeated: else 400); the drive code pattern (404
// drive_not_found, no query); the drive row (404 drive_not_found: the drive list is read with no
// parameter and compared in memory, so no statement holds the text of the path, planner decision
// P4); the version pattern (400); the value of `list` (400); then the store (404
// version_not_found or recheck_not_found). The file comes from 1 read-only repeatable-read
// transaction: the count and each keyset batch of 1000 entries see 1 snapshot, and the file is
// never held in memory. At most RECHECK_EXPORT_MAX_RUNNING downloads run at the same time in 1
// API process (lead decision C1): each holds 1 connection of the staff pool for its time; 1 more
// gets 429 too_many_requests with Retry-After, after the input checks and with no audit event. The
// audit event drive_config.recheck_exported is written and committed on
// a second connection before the first byte; an error there gives 500 with no file byte. An error
// after the first byte gives 1 log line and the response is destroyed. A log line never holds an
// entry, a CSV line or a header value (lead decision L4).
import { BadRequestException, HttpException, Inject, Injectable } from '@nestjs/common';
import { errorFields, withAudit } from '@prb/audit';
import {
  RECHECK_EXPORT_BATCH,
  findRecheckExport,
  readRecheckExportItems,
  type CentralTables,
  type RecheckExportList,
} from '@prb/drive-config/publish';
import { CodedHttpException, LOGGER } from '@prb/http';
import type { Response } from 'express';
import { sql, type Kysely } from 'kysely';
import type { Logger } from 'pino';
import { closedCheck, writable } from '../common/response-stream.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { versionNumber } from './drive-publish.dto.js';
import { checkDriveCode, coded, type PublishCall } from './drive-publish.service.js';
import { recheckCsvLine, recheckCsvStart, recheckExportFileName } from './recheck-csv.js';

/** At most this number of export streams run in 1 API process at the same time (P9). */
export const RECHECK_EXPORT_MAX_RUNNING = 2;
/** The value of Retry-After of the 429 answer, in seconds. */
export const RECHECK_EXPORT_RETRY_SECONDS = 5;

// The tables of the store as a type that $extendTables of Kysely takes (an index signature).
type Tables = { [K in keyof CentralTables]: CentralTables[K] };

const LISTS: readonly string[] = ['not_eligible', 'fee_changes'] satisfies RecheckExportList[];

function isList(value: string | undefined): value is RecheckExportList {
  return value !== undefined && LISTS.includes(value);
}

// The work of a read event: no data change.
function noWork(): Promise<void> {
  return Promise.resolve();
}

@Injectable()
export class RecheckExportService {
  // The pool of the runtime with the types of the tables of the store.
  private readonly central: Kysely<CentralTables>;
  // The number of the running export streams.
  private running = 0;

  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.central = runtime.db.$extendTables<Tables>();
  }

  /** Checks the input, writes the audit event, then streams the file. */
  async stream(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    query: Partial<Record<'list', string>>,
    res: Response,
  ): Promise<void> {
    checkDriveCode(driveCode);
    const progress = { started: false, rowsSent: 0 };
    let version: number | null = null;
    let list: RecheckExportList | null = null;
    try {
      // A fixed query with no input: the drive is checked before the version (P4).
      const drives = await sql<{
        drive_code: string;
      }>`select drive_code from drive_database`.execute(this.central);
      if (!drives.rows.some((drive) => drive.drive_code === driveCode)) {
        throw coded('drive_not_found');
      }
      version = versionNumber(versionText);
      if (!isList(query.list)) throw new BadRequestException();
      list = query.list;
      if (this.running >= RECHECK_EXPORT_MAX_RUNNING) {
        throw new CodedHttpException(429, 'too_many_requests', {
          retryAfterSeconds: RECHECK_EXPORT_RETRY_SECONDS,
        });
      }
      this.running += 1;
      try {
        await this.run(call, driveCode, version, list, res, progress);
      } finally {
        this.running -= 1;
      }
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'recheck_export_failed',
          ...errorFields(error),
          requestId: call.requestId,
          accountId: call.actor.id,
          driveCode,
          version,
          list,
          rowsSent: progress.rowsSent,
        },
        're-check export error',
      );
      if (!progress.started) throw error;
      res.destroy();
      return;
    }
    if (!res.destroyed && !res.writableEnded) res.end();
  }

  // The transaction of the file: the count, the audit event, the headers and the batches. Stops
  // when a batch has fewer entries than RECHECK_EXPORT_BATCH or the client is gone.
  private async run(
    call: PublishCall,
    driveCode: string,
    version: number,
    list: RecheckExportList,
    res: Response,
    progress: { started: boolean; rowsSent: number },
  ): Promise<void> {
    const isClosed = closedCheck(res);
    await this.central
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (trx) => {
        const found = await findRecheckExport(trx, driveCode, version, list);
        if (!found.ok) throw coded(found.code);
        const { recheckId, rows } = found;
        const fileName = recheckExportFileName(driveCode, version, list);
        await withAudit(
          this.runtime.db,
          call.auditOf({
            action: 'drive_config.recheck_exported',
            objectType: 'drive_config',
            objectId: `${driveCode}/${String(version)}`,
            newValue: { list, rows, fileName, recheckId },
          }),
          noWork,
        );
        if (isClosed()) return;
        res.status(200);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        progress.started = true;
        let ready = res.write(recheckCsvStart(list));
        let afterId: string | null = null;
        for (;;) {
          if (!ready && !isClosed()) await writable(res, isClosed);
          if (isClosed()) return;
          const items = await readRecheckExportItems(trx, {
            recheckId,
            list,
            afterId,
            limit: RECHECK_EXPORT_BATCH,
          });
          if (isClosed()) return;
          if (items.length > 0) {
            ready = res.write(items.map((item) => recheckCsvLine(list, item)).join(''));
            progress.rowsSent += items.length;
            afterId = items[items.length - 1]?.applicationId ?? afterId;
          }
          if (items.length < RECHECK_EXPORT_BATCH) return;
        }
      });
  }
}
