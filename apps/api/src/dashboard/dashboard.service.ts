// The dashboard of the admin group (R1-24, design §6.4, §10, §14): the ready drives in the scope of
// the caller, and the counts of the R1-04 statistics job for 1 drive. The read functions of
// @prb/summary read the tables (no SQL here). Each read is 1 withAudit with no data change
// (design §14 point 1): 1 audit event and 0 change rows. A refused read writes no event. A
// database error gives 1 log line and 500 with no detail.
import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import { allows, type StaffAccount, type StaffGrant } from '@prb/staff';
import {
  DRIVE_CODE_PATTERN,
  readDashboardDrives,
  readDriveStatistics,
  type StatisticCount,
} from '@prb/summary';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { visibleDrives } from './drive-scope.js';

const PERMISSION = 'dashboard.read';
const OBJECT_TYPE = 'drive';

export interface DashboardCall {
  actor: StaffAccount;
  grants: readonly StaffGrant[];
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

export interface DrivesBody {
  drives: { driveCode: string; calculatedAt: string | null }[]; // calculatedAt: ISO 8601
}

export interface StatisticsBody {
  driveCode: string;
  calculatedAt: string | null; // ISO 8601; null: no run yet
  applications: number;
  byStage: StatisticCount[];
  byState: StatisticCount[];
  byCategory: StatisticCount[];
  byGender: StatisticCount[];
  byDistrict: StatisticCount[];
  byPost: StatisticCount[];
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

@Injectable()
export class DashboardService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The ready drives that dashboard.read allows for the caller, in the order of the drive code.
  // No such drive and no dashboard.read for all drives: 403 (planner decision D6). A super admin
  // or a PRB admin with no ready drive gets an empty list. 1 audit event
  // dashboard.drive_list_read.
  drives(call: DashboardCall): Promise<DrivesBody> {
    const { role } = call.actor;
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({ action: 'dashboard.drive_list_read', objectType: OBJECT_TYPE }),
        async (trx) => {
          const rows = await readDashboardDrives(trx);
          const visible = visibleDrives(rows, (driveCode) =>
            allows(role, call.grants, PERMISSION, { kind: 'drive', driveCode }),
          );
          if (visible.length === 0 && !allows(role, call.grants, PERMISSION, { kind: 'all' })) {
            // The transaction rolls back: no audit event.
            throw new ForbiddenException();
          }
          return {
            drives: visible.map((drive) => ({
              driveCode: drive.driveCode,
              calculatedAt: drive.calculatedAt?.toISOString() ?? null,
            })),
          };
        },
      ),
    );
  }

  // The counts of 1 ready drive. StaffGuard already checked dashboard.read for the drive. A code
  // that is not a ready drive: 404 drive_not_found and no audit event. A code that does not have
  // the form of a drive code does not go to the audit context (it can hold a NUL character). 1
  // audit event dashboard.statistics_read.
  statistics(call: DashboardCall, driveCode: string): Promise<StatisticsBody> {
    return this.guarded(call, async () => {
      if (!DRIVE_CODE_PATTERN.test(driveCode)) throw driveNotFound();
      const context = call.auditOf({
        action: 'dashboard.statistics_read',
        objectType: OBJECT_TYPE,
        objectId: driveCode,
      });
      const view = await withAudit(this.runtime.db, context, async (trx) => {
        const found = await readDriveStatistics(trx, driveCode);
        if (found === undefined) throw driveNotFound();
        return found;
      });
      return { ...view, calculatedAt: view.calculatedAt?.toISOString() ?? null };
    });
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row)
  // and 500.
  private async guarded<T>(call: DashboardCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'dashboard_read_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'dashboard read error',
      );
      throw new InternalServerErrorException();
    }
  }
}
