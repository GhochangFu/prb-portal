// The service of the audit log view (R1-28, design §14). The read functions of @prb/audit read the
// audit tables from the read pools of AuditReadDatabases (no SQL here). Each successful read
// writes 1 audit event in the central database (withAudit with no data change, design §14
// point 1): 1 event and 0 change rows. A refused or failed read writes no event, and a read whose
// event cannot be written gives 500 and no data. A drive database that does not answer gives 503;
// each other error gives 1 log line with no filter value, no row value, no URL and no host, and
// 500.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  buildChainStatus,
  errorFields,
  findAuditEvent,
  isUnavailable,
  listAuditEvents,
  readLastChainChecks,
  withAudit,
  type AuditChainStatus,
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
import { decodeAuditCursor, encodeAuditCursor, filterDigest } from './cursor.js';
import {
  filterRecord,
  parseDetailQuery,
  parseEventId,
  parseListQuery,
  type AuditViewFilter,
} from './filter.js';
import { jsonObjectText } from './json-body.js';

const EVENT_OBJECT = 'audit_event';
const CHAIN_OBJECT = 'audit_chain';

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

// The work of a read event: no data change.
function noWork(): Promise<void> {
  return Promise.resolve();
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

// The time with 3 decimals (cut) of a text with 6 decimals.
function millisOf(recordedAt: string): string {
  return `${recordedAt.slice(0, 23)}Z`;
}

function eventFilterOf(filter: AuditViewFilter): AuditEventFilter {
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
      const { filter, limit, cursor } = parsed;
      // Source change: Task 8.
      if (filter.source !== 'event') throw new BadRequestException();
      const digest = filterDigest(filter);
      const position = cursor === null ? null : decodeAuditCursor(cursor, digest);
      if (cursor !== null && position === null) throw new BadRequestException();
      const source = await this.resolve(filter.db);
      const rows = await this.onSource(source, () =>
        listAuditEvents(source.db, eventFilterOf(filter), position, limit + 1),
      );
      const page = rows.slice(0, limit);
      const last = page[limit - 1];
      const nextCursor =
        rows.length > limit && last !== undefined
          ? encodeAuditCursor({ recordedAt: last.recordedAt, id: last.id }, digest)
          : null;
      const databases = await this.databases.names();
      await withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'audit.list_read',
          objectType: EVENT_OBJECT,
          objectId: null,
          newValue: {
            filter: filterRecord(filter),
            limit,
            page: cursor === null ? 'first' : 'next',
            returned: page.length,
          },
        }),
        noWork,
      );
      return JSON.stringify({
        range: { from: filter.from.toISOString(), to: filter.to.toISOString() },
        databases,
        items: page.map((row) => eventItem(row, filter.db)),
        nextCursor,
      });
    });
  }

  // The JSON text of the detail of 1 event, with the JSON texts of PostgreSQL (planner decision
  // D6). 1 audit event audit.event_read.
  detail(call: AuditCall, idText: string, query: unknown): Promise<string> {
    return this.guarded(call, async () => {
      const id = parseEventId(idText);
      const parsed = parseDetailQuery(query);
      if (id === null || parsed === null) throw new BadRequestException();
      // Source change: Task 8.
      if (parsed.source !== 'event') throw new BadRequestException();
      const source = await this.resolve(parsed.db);
      const row = await this.onSource(source, () => findAuditEvent(source.db, id));
      if (row === undefined) throw new CodedHttpException(404, 'audit_event_not_found');
      await withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'audit.event_read',
          objectType: EVENT_OBJECT,
          objectId: `${parsed.db}:${id}`,
        }),
        noWork,
      );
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

  // The chain status: the last check of each audit chain (lead decision Q2: no store, no anchor
  // time). Reads only the central database: no drive pool, no setting, no job, no check row. A
  // query parameter gives 400. 1 audit event audit.chain_status_read.
  chains(call: AuditCall, query: unknown): Promise<AuditChainStatus> {
    return this.guarded(call, async () => {
      if (typeof query !== 'object' || query === null || Object.keys(query).length > 0) {
        throw new BadRequestException();
      }
      const ready = await this.databases.ready();
      const checks = await readLastChainChecks(this.databases.centralDb());
      const status = buildChainStatus(ready, checks);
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

  export(call: AuditCall, query: unknown): Promise<void> {
    return this.notBuilt(call, query);
  }

  // A route that a later task builds: 500.
  private notBuilt(...parts: unknown[]): Promise<never> {
    return Promise.reject(new InternalServerErrorException(`not built (${String(parts.length)})`));
  }

  // The source database of a db value of the form of the rule. Not a ready drive: 404.
  private async resolve(db: string): Promise<AuditSourceDb> {
    const source = await this.databases.resolve(db);
    if (source === undefined) throw driveNotFound();
    return source;
  }

  // A read of the source database. An error of a drive pool that does not answer becomes
  // DriveUnavailable (503 in guarded).
  private async onSource<T>(source: AuditSourceDb, read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (source.driveCode !== null && isUnavailable(error)) {
        throw new DriveUnavailable(source.driveCode, error);
      }
      throw error;
    }
  }

  // An HttpException goes to the caller. A drive that does not answer: 1 log line and 503. Each
  // other error: 1 log line and 500.
  private async guarded<T>(call: AuditCall, run: () => Promise<T>): Promise<T> {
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
