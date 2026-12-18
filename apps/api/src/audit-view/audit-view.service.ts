// The service of the audit log view (R1-28, design §14). The read functions of @prb/audit read the
// audit tables from the read pools of AuditReadDatabases (no SQL here). Each successful read
// writes 1 audit event in the central database (withAudit with no data change, design §14
// point 1): 1 event and 0 change rows. A refused or failed read writes no event, and a read whose
// event cannot be written gives 500 and no data. A drive database that does not answer gives 503;
// a statement that passes its statement timeout (R1-28 gate) gives 503 too; each other error gives
// 1 log line with no filter value, no row value, no URL and no host, and 500.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  auditChainKeys,
  buildChainStatus,
  errorFields,
  findAuditChange,
  findAuditEvent,
  listAuditChanges,
  isStatementTimeout,
  isUnavailable,
  listAuditEvents,
  readLastAnchorRuns,
  readLastChainChecks,
  withAudit,
  type AuditChainStatus,
  type AuditChangeFilter,
  type AuditChangeRow,
  type AuditContext,
  type AuditEventFilter,
  type AuditEventRow,
} from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import type { StaffAccount } from '@prb/staff';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { AuditReadDatabases, type AuditSourceDb } from './audit-databases.js';
import { encodeAuditCursor, filterDigest } from './cursor.js';
import {
  filterRecord,
  parseDetailQuery,
  parseEventId,
  parseListQuery,
  type AuditViewFilter,
} from './filter.js';
import { jsonObjectText } from './json-body.js';
import { CHAIN_OBJECT, CHANGE_OBJECT, EVENT_OBJECT, millisOf, noWork } from './shared.js';

export interface AuditCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

// An error of a drive pool that does not answer.
class DriveUnavailable extends Error {
  constructor(
    readonly driveCode: string,
    readonly inner: unknown,
  ) {
    super('drive_unavailable');
  }
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

export function eventFilterOf(filter: AuditViewFilter): AuditEventFilter {
  return {
    from: filter.from.toISOString(),
    to: filter.to.toISOString(),
    actorId: filter.actorId,
    actorRole: filter.actorRole,
    action: filter.action,
    objectType: filter.objectType,
    objectId: filter.objectId,
  };
}

export function changeFilterOf(filter: AuditViewFilter): AuditChangeFilter {
  return {
    from: filter.from.toISOString(),
    to: filter.to.toISOString(),
    actorId: filter.actorId,
    actorRole: filter.actorRole,
    tableName: filter.tableName,
    operation: filter.operation,
    rowId: filter.rowId,
  };
}

// The JSON text of a list item of source change (planner decision D8): rowKey is the JSON text
// of PostgreSQL.
function changeItemFields(row: AuditChangeRow, database: string): Record<string, unknown> {
  return {
    id: row.id,
    database,
    recordedAt: millisOf(row.recordedAt),
    actorId: row.actorId,
    actorRole: row.actorRole,
    tableName: row.tableName,
    operation: row.operation,
    ip: row.ip,
    device: row.device,
    reason: row.reason,
    orderNo: row.orderNo,
    requestId: row.requestId,
    dbUser: row.dbUser,
    linked: row.linked,
  };
}

// The fields of a list item of source event.
function eventItem(row: AuditEventRow, database: string): Record<string, unknown> {
  return {
    id: row.id,
    database,
    recordedAt: millisOf(row.recordedAt),
    actorId: row.actorId,
    actorRole: row.actorRole,
    action: row.action,
    objectType: row.objectType,
    objectId: row.objectId,
    ip: row.ip,
    device: row.device,
    reason: row.reason,
    orderNo: row.orderNo,
    requestId: row.requestId,
    linked: row.linked,
  };
}

@Injectable()
export class AuditViewService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditReadDatabases) private readonly databases: AuditReadDatabases,
  ) {}

  // The JSON text of { range, databases, items, nextCursor }. 1 audit event audit.list_read.
  list(call: AuditCall, query: unknown): Promise<string> {
    return this.guarded(call, async () => {
      const parsed = parseListQuery(query, this.runtime.now());
      if (parsed === null) throw new BadRequestException();
      const { filter, limit, position } = parsed;
      const digest = filterDigest(filter);
      const rows: { recordedAt: string; id: string }[] = [];
      let items: string[] = [];
      await this.withSource(filter.db, async (source) => {
        if (filter.source === 'change') {
          const found = await this.onSource(source, () =>
            listAuditChanges(source.db, changeFilterOf(filter), position, limit + 1),
          );
          rows.push(...found);
          items = found
            .slice(0, limit)
            .map((row) =>
              jsonObjectText(changeItemFields(row, filter.db), { rowKey: row.rowKeyText }),
            );
        } else {
          const found = await this.onSource(source, () =>
            listAuditEvents(source.db, eventFilterOf(filter), position, limit + 1),
          );
          rows.push(...found);
          items = found.slice(0, limit).map((row) => JSON.stringify(eventItem(row, filter.db)));
        }
      });
      const last = rows[limit - 1];
      const nextCursor =
        rows.length > limit && last !== undefined
          ? encodeAuditCursor({ recordedAt: last.recordedAt, id: last.id }, digest)
          : null;
      const databases = await this.databases.names();
      await withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'audit.list_read',
          objectType: filter.source === 'change' ? CHANGE_OBJECT : EVENT_OBJECT,
          objectId: null,
          newValue: {
            filter: filterRecord(filter),
            limit,
            page: position === null ? 'first' : 'next',
            returned: items.length,
          },
        }),
        noWork,
      );
      // The body is built as text: the JSON texts of PostgreSQL stay as they are (D6).
      const range = JSON.stringify({
        from: filter.from.toISOString(),
        to: filter.to.toISOString(),
      });
      return `{"range":${range},"databases":${JSON.stringify(databases)},"items":[${items.join(',')}],"nextCursor":${JSON.stringify(nextCursor)}}`;
    });
  }

  // The JSON text of the detail of 1 event, with the JSON texts of PostgreSQL (planner decision
  // D6). 1 audit event audit.event_read.
  detail(call: AuditCall, idText: string, query: unknown): Promise<string> {
    return this.guarded(call, async () => {
      const id = parseEventId(idText);
      const parsed = parseDetailQuery(query);
      if (id === null || parsed === null) throw new BadRequestException();
      if (parsed.source === 'change') {
        const change = await this.withSource(parsed.db, (source) =>
          this.onSource(source, () => findAuditChange(source.db, id)),
        );
        if (change === undefined) throw new CodedHttpException(404, 'audit_event_not_found');
        await this.readEvent(call, CHANGE_OBJECT, `${parsed.db}:${id}`);
        return jsonObjectText(
          {
            ...changeItemFields(change, parsed.db),
            seq: change.seq,
            prevHash: change.prevHash,
            hash: change.hash,
            linkedAt: change.linkedAt,
            txid: change.txid,
          },
          { rowKey: change.rowKeyText, oldRow: change.oldRowText, newRow: change.newRowText },
        );
      }
      const row = await this.withSource(parsed.db, (source) =>
        this.onSource(source, () => findAuditEvent(source.db, id)),
      );
      if (row === undefined) throw new CodedHttpException(404, 'audit_event_not_found');
      await this.readEvent(call, EVENT_OBJECT, `${parsed.db}:${id}`);
      return jsonObjectText(
        {
          ...eventItem(row, parsed.db),
          seq: row.seq,
          prevHash: row.prevHash,
          hash: row.hash,
          linkedAt: row.linkedAt,
          dbUser: row.dbUser,
          txid: row.txid,
        },
        { oldValue: row.oldValueText, newValue: row.newValueText },
      );
    });
  }

  // The read event of a detail.
  private async readEvent(call: AuditCall, objectType: string, objectId: string): Promise<void> {
    await withAudit(
      this.runtime.db,
      call.auditOf({ action: 'audit.event_read', objectType, objectId }),
      noWork,
    );
  }

  // The chain status: the last check of each audit chain (lead decision Q2: no store) and, R1-65,
  // the last anchor time of each chain from the run rows of the anchor job. Reads only the central
  // database: no drive pool, no setting, no job, no check row, no run row is written. A query
  // parameter gives 400. 1 audit event audit.chain_status_read.
  chains(call: AuditCall, query: unknown): Promise<AuditChainStatus> {
    return this.guarded(call, async () => {
      if (typeof query !== 'object' || query === null || Object.keys(query).length > 0) {
        throw new BadRequestException();
      }
      const ready = await this.databases.ready();
      const central = this.databases.centralDb();
      const checks = await readLastChainChecks(central);
      const runs = await readLastAnchorRuns(central, auditChainKeys(ready, checks));
      const status = buildChainStatus(ready, checks, runs, this.runtime.now());
      await withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'audit.chain_status_read',
          objectType: CHAIN_OBJECT,
          objectId: null,
        }),
        noWork,
      );
      return status;
    });
  }

  // The source database of a db value of the form of the rule. Not a ready drive: 404.
  async resolve(db: string): Promise<AuditSourceDb> {
    const source = await this.databases.resolve(db);
    if (source === undefined) throw driveNotFound();
    return source;
  }

  // The source database of db for the time of run: the request releases its drive pool at the end
  // (a retired pool closes after its last user, R1-28 review).
  async withSource<T>(db: string, run: (source: AuditSourceDb) => Promise<T>): Promise<T> {
    const source = await this.resolve(db);
    try {
      return await run(source);
    } finally {
      source.release();
    }
  }

  // A read of the source database. An error of a drive pool that does not answer becomes
  // DriveUnavailable (503 in guarded).
  async onSource<T>(source: AuditSourceDb, read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (source.driveCode !== null && isUnavailable(error)) {
        throw new DriveUnavailable(source.driveCode, error);
      }
      throw error;
    }
  }

  // An HttpException goes to the caller. A drive that does not answer, or a statement that passed
  // its statement timeout (SQLSTATE 57014): 1 log line and 503. Each other error: 1 log line and
  // 500. The export (AuditExportService) uses resolve, onSource and
  // guarded too.
  async guarded<T>(call: AuditCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof DriveUnavailable) {
        this.logger.warn(
          {
            event: 'audit_view_database_unavailable',
            driveCode: error.driveCode,
            requestId: call.requestId,
            ...errorFields(error.inner),
          },
          'audit database unavailable',
        );
        throw new CodedHttpException(503, 'audit_database_unavailable');
      }
      if (isStatementTimeout(error)) {
        this.logger.warn(
          {
            event: 'audit_view_statement_timeout',
            accountId: call.actor.id,
            requestId: call.requestId,
            ...errorFields(error),
          },
          'audit read statement timeout',
        );
        throw new CodedHttpException(503, 'audit_database_unavailable');
      }
      this.logger.error(
        {
          event: 'audit_view_read_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'audit view read error',
      );
      throw new InternalServerErrorException();
    }
  }
}
