// The reads of the master data in the admin group (R1-107, design §7, §10, §14): a page of a list,
// 1 row with its use, and the export in the format of the loader file. Each read is 1 withAudit
// with no data change. The SQL is in the packages of the masters and of the drive
// configuration; an answer has only counts of profiles, never a value of a candidate. An error
// that is not expected gives 1 log line and 500 with no detail.
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { listVersionsOfArea, type AreaVersionUse } from '@prb/drive-config/read';
import { LOGGER } from '@prb/http';
import {
  MasterChangeError,
  MasterStateRefused,
  exportMastersText,
  listMasterRows,
  parentListOf,
  readMasterDetail,
  type MasterCount,
  type MasterDetail,
  type MasterList,
  type MasterRow,
} from '@prb/profile';
import type { StaffAccount } from '@prb/staff';
import type { Response } from 'express';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { cursorOf, isCodeOf, readCursor, type MasterFilter } from './cursor.js';
import { httpErrorOf, masterNotFound } from './errors.js';
import type { MasterListQueryDto } from './master-data.dto.js';

const OBJECT_TYPE = 'master';
const DEFAULT_LIMIT = 50;

export interface MasterDataCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

export interface MasterPageAnswer {
  items: MasterRow[];
  nextCursor: string | null;
  total: number; // the rows of the filters, all pages
}

export interface MasterDetailAnswer {
  row: MasterRow;
  parentInactive: boolean;
  // null: the number does not apply to the list.
  use: {
    profiles: number | null;
    residents: number | null;
    subdivisions: MasterCount | null;
    policeStations: MasterCount | null;
    driveVersions: AreaVersionUse[] | null;
  };
  inactiveBlock: MasterDetail['inactiveBlock'];
}

// The drive versions whose rules name the row. Only a district and a subdivision can be there.
async function driveVersionsOf(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
): Promise<AreaVersionUse[] | null> {
  if (list === 'districts') return listVersionsOfArea(trx, 'district', code);
  return list === 'subdivisions' ? listVersionsOfArea(trx, 'subdivision', code) : null;
}

// masters-<YYYYMMDD>T<HHMMSS>Z.json, in UTC.
function exportFileName(now: Date): string {
  return `masters-${now.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z.json`;
}

// The number of rows of each list of the export text.
function rowCountsOf(text: string): Record<string, number> {
  const file = JSON.parse(text) as Record<string, unknown[]>;
  return Object.fromEntries(Object.entries(file).map(([list, rows]) => [list, rows.length]));
}

@Injectable()
export class MasterDataService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // 400 (no audit row) for a parent of a list with no parent or with a wrong form, and for a cursor
  // that is changed or of another list or filter.
  list(
    call: MasterDataCall,
    list: MasterList,
    query: MasterListQueryDto,
  ): Promise<MasterPageAnswer> {
    return this.guarded(call, async () => {
      const filter: MasterFilter = {
        q: query.q === undefined || query.q === '' ? null : query.q,
        parent: query.parent ?? null,
        active: query.active === undefined ? null : query.active === 'true',
      };
      if (filter.parent !== null) {
        const parentList = parentListOf(list);
        if (parentList === null || !isCodeOf(parentList, filter.parent)) {
          throw new BadRequestException();
        }
      }
      const after = query.cursor === undefined ? null : readCursor(list, filter, query.cursor);
      if (after === undefined) throw new BadRequestException();
      const limit = query.limit === undefined ? DEFAULT_LIMIT : Number(query.limit);
      return withAudit(
        this.runtime.db,
        call.auditOf({ action: 'master.list_read', objectType: OBJECT_TYPE }),
        async (trx): Promise<MasterPageAnswer> => {
          const page = await listMasterRows(trx, list, { ...filter, after, limit });
          const last = page.items.at(-1);
          return {
            items: page.items,
            nextCursor: page.more && last !== undefined ? cursorOf(list, filter, last.code) : null,
            total: page.total,
          };
        },
        {
          newValue: (answer) => ({
            list,
            filter: Object.fromEntries(
              Object.entries(filter).filter(([, value]) => value !== null),
            ),
            limit,
            returned: answer.items.length,
            total: answer.total,
          }),
        },
      );
    });
  }

  // 404 master_not_found (no audit row). A code with a wrong form makes no database call. The
  // numbers are from 1 state of the tables.
  get(call: MasterDataCall, list: MasterList, code: string): Promise<MasterDetailAnswer> {
    return this.guarded(call, async () => {
      if (!isCodeOf(list, code)) throw masterNotFound();
      return withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'master.read',
          objectType: OBJECT_TYPE,
          objectId: `${list}/${code}`,
        }),
        async (trx): Promise<MasterDetailAnswer> => {
          const detail = await readMasterDetail(trx, list, code);
          if (detail === undefined) throw masterNotFound();
          const { row, parentInactive, inactiveBlock, ...use } = detail;
          const driveVersions = await driveVersionsOf(trx, list, code);
          return { row, parentInactive, use: { ...use, driveVersions }, inactiveBlock };
        },
        { isolationLevel: 'repeatable read' },
      );
    });
  }

  // 409 master_wb_required, or 500 and 1 log line, when the loader refuses the state of the tables
  // (no audit row). The audit event is committed before the first byte goes out.
  async export(call: MasterDataCall, res: Response): Promise<void> {
    const bytes = await this.guarded(call, async () => {
      const text = await withAudit(
        this.runtime.db,
        call.auditOf({ action: 'master.export', objectType: OBJECT_TYPE }),
        exportMastersText,
        {
          isolationLevel: 'repeatable read',
          newValue: (made) => ({
            rows: rowCountsOf(made),
            sha256: createHash('sha256').update(made, 'utf8').digest('hex'),
          }),
        },
      );
      return Buffer.from(text, 'utf8');
    });
    res.status(200);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${exportFileName(this.runtime.now())}"`,
    );
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(bytes);
  }

  // An HttpException goes to the caller, and a refusal of @prb/profile gives its status and code.
  // Each other error gives 1 log line (no value of a row) and 500.
  private async guarded<T>(call: MasterDataCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof MasterChangeError) throw httpErrorOf(error);
      this.logger.error(
        {
          event: 'master_data_admin_error',
          ...errorFields(error),
          // The message of MasterStateRefused is only the code of the loader.
          ...(error instanceof MasterStateRefused ? { loaderCode: error.message } : {}),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'master data admin error',
      );
      throw new InternalServerErrorException();
    }
  }
}
