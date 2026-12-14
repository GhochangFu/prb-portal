// The CSV export of the audit log view (R1-28, design §14, §11.2 item 8; planner decision D10). The
// export reads keyset batches of AUDIT_EXPORT_BATCH rows in 1 read-only transaction of the level
// repeatable read (1 snapshot), and writes each batch to the response: the file is never held in
// memory. When res.write gives false, the export waits for drain (or close). A close of the client
// stops the export; it is not an error.
//
// The audit event audit.export commits (staff pool) before the first byte of the file (lead
// decision Q8). The snapshot of the count is older than the event, so the file does not have its
// own event. An error before the first byte follows the error rule of AuditViewService.guarded
// (400, 404, 422, 503, 500 as JSON). An error after the first byte: 1 log line with no value and
// the response is destroyed (the client sees a broken download, never a short file that ends
// normally).
//
// R1-28 review: 1 export at a time for each database (in this process). The export holds 1
// connection of the read pool (AUDIT_READ_POOL_MAX 4, AUDIT_DRIVE_POOL_MAX 2) for its time, so the
// list and the detail always keep a connection. A second export of the same database gets 429
// audit_export_in_progress (Retry-After AUDIT_EXPORT_RETRY_SECONDS) before any audit event, after
// the checks of the filter (400) and of the database (404).
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  countAuditChanges,
  countAuditEvents,
  errorFields,
  exportAuditChanges,
  exportAuditEvents,
  withAudit,
  type AuditReadPosition,
} from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import type { Response } from 'express';
import { sql, type Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { AuditReadDatabases, type AuditSourceDb } from './audit-databases.js';
import {
  AuditViewService,
  changeFilterOf,
  eventFilterOf,
  type AuditCall,
} from './audit-view.service.js';
import {
  CHANGE_CSV_HEADER,
  EVENT_CSV_HEADER,
  changeCsvLine,
  csvFileStart,
  eventCsvLine,
} from './csv.js';
import {
  AUDIT_EXPORT_MAX_ROWS,
  exportFileName,
  filterRecord,
  parseExportQuery,
  type AuditViewFilter,
} from './filter.js';
import { CHANGE_OBJECT, EVENT_OBJECT, noWork } from './shared.js';

export const AUDIT_EXPORT_BATCH = 1000;
export const AUDIT_EXPORT_RETRY_SECONDS = 5;

// 1 batch of the export: the CSV lines, the count of the rows and the position of the last row.
interface ExportBatch {
  text: string;
  rows: number;
  last: AuditReadPosition;
}

// The parts of the export of 1 source table.
interface ExportPlan {
  objectType: string;
  header: readonly string[];
  count(db: Kysely<unknown>, max: number): Promise<number>;
  batch(db: Kysely<unknown>, position: AuditReadPosition, limit: number): Promise<ExportBatch>;
}

function batchOf<R extends { recordedAt: string; id: string }>(
  rows: readonly R[],
  line: (row: R) => string,
): ExportBatch {
  const last = rows.at(-1);
  return {
    text: rows.map(line).join(''),
    rows: rows.length,
    last: last === undefined ? null : { recordedAt: last.recordedAt, id: last.id },
  };
}

function eventPlan(filter: AuditViewFilter): ExportPlan {
  const events = eventFilterOf(filter);
  return {
    objectType: EVENT_OBJECT,
    header: EVENT_CSV_HEADER,
    count: (db, max) => countAuditEvents(db, events, max),
    batch: async (db, position, limit) =>
      batchOf(await exportAuditEvents(db, events, position, limit), (row) =>
        eventCsvLine(row, filter.db),
      ),
  };
}

function changePlan(filter: AuditViewFilter): ExportPlan {
  const changes = changeFilterOf(filter);
  return {
    objectType: CHANGE_OBJECT,
    header: CHANGE_CSV_HEADER,
    count: (db, max) => countAuditChanges(db, changes, max),
    batch: async (db, position, limit) =>
      batchOf(await exportAuditChanges(db, changes, position, limit), (row) =>
        changeCsvLine(row, filter.db),
      ),
  };
}

// True when the response can take no more bytes: the client has gone (close), or the response
// is destroyed or ended. The close can come before the first write (a client that goes away
// during the count), so the listener is set at the start of the export and the flags of res are
// read too.
type ClosedCheck = () => boolean;

function closedCheck(res: Response): ClosedCheck {
  // The flag changes in the close listener.
  const state = { closed: false };
  res.once('close', () => {
    state.closed = true;
  });
  return () => state.closed || res.destroyed || res.writableEnded;
}

// Resolves when the response can take more bytes (drain) or is closed.
function writable(res: Response, isClosed: ClosedCheck): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      res.off('drain', done);
      res.off('close', done);
      resolve();
    };
    res.on('drain', done);
    res.on('close', done);
    if (isClosed()) done();
  });
}

@Injectable()
export class AuditExportService {
  // The databases ('central' or a drive code) with a running export.
  private readonly running = new Set<string>();

  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditViewService) private readonly view: AuditViewService,
    @Inject(AuditReadDatabases) private readonly databases: AuditReadDatabases,
  ) {}

  // Sends the CSV file to res. Before the first byte it throws an HttpException, and the filter of
  // @prb/http makes the JSON answer.
  export(call: AuditCall, query: unknown, res: Response): Promise<void> {
    return this.view.guarded(call, async () => {
      const filter = parseExportQuery(query, this.runtime.now());
      if (filter === null) throw new BadRequestException();
      await this.view.withSource(filter.db, async (source) => {
        if (this.running.has(filter.db)) {
          throw new CodedHttpException(429, 'audit_export_in_progress', {
            retryAfterSeconds: AUDIT_EXPORT_RETRY_SECONDS,
          });
        }
        this.running.add(filter.db);
        try {
          await this.run(call, filter, source, res);
        } finally {
          this.running.delete(filter.db);
        }
      });
    });
  }

  // The export of 1 database (its slot is taken).
  private async run(
    call: AuditCall,
    filter: AuditViewFilter,
    source: AuditSourceDb,
    res: Response,
  ): Promise<void> {
    const plan = filter.source === 'change' ? changePlan(filter) : eventPlan(filter);
    const fileName = exportFileName(filter);
    const isClosed = closedCheck(res);
    // An object: the flag changes in a callback.
    const state = { started: false };
    try {
      await this.view.onSource(source, () =>
        source.db
          .transaction()
          .setIsolationLevel('repeatable read')
          .setAccessMode('read only')
          .execute(async (trx) => {
            // R1-28 gate: the count and each batch have the statement timeout of an export (the
            // pool has the shorter one of a read). A count that passes it gives 503.
            await sql`select pg_catalog.set_config('statement_timeout', ${String(this.databases.exportTimeoutMs())}, true)`.execute(
              trx,
            );
            const rows = await plan.count(trx, AUDIT_EXPORT_MAX_ROWS + 1);
            if (rows > AUDIT_EXPORT_MAX_ROWS) {
              throw new CodedHttpException(422, 'export_too_large', {
                details: { limit: AUDIT_EXPORT_MAX_ROWS },
              });
            }
            await withAudit(
              this.runtime.db,
              call.auditOf({
                action: 'audit.export',
                objectType: plan.objectType,
                objectId: null,
                newValue: { filter: filterRecord(filter), fileName, rows },
              }),
              noWork,
            );
            state.started = true;
            await this.stream(trx, plan, fileName, res, isClosed);
          }),
      );
    } catch (error) {
      if (!state.started) throw error;
      this.logger.error(
        { event: 'audit_view_export_error', ...errorFields(error), requestId: call.requestId },
        'audit export error',
      );
      res.destroy();
      return;
    }
    // The transaction has ended (commit) before the end of the file.
    if (!res.destroyed) res.end();
  }

  // The header and the batches. Stops when a batch has fewer rows than AUDIT_EXPORT_BATCH or the
  // response is closed.
  private async stream(
    db: Kysely<unknown>,
    plan: ExportPlan,
    fileName: string,
    res: Response,
    isClosed: ClosedCheck,
  ): Promise<void> {
    if (isClosed()) return;
    res.status(200);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    let ready = res.write(csvFileStart(plan.header));
    let position: AuditReadPosition = null;
    for (;;) {
      if (!ready && !isClosed()) await writable(res, isClosed);
      if (isClosed()) return;
      const batch = await plan.batch(db, position, AUDIT_EXPORT_BATCH);
      if (isClosed()) return;
      if (batch.rows > 0) ready = res.write(batch.text);
      position = batch.last;
      if (batch.rows < AUDIT_EXPORT_BATCH) return;
    }
  }
}
