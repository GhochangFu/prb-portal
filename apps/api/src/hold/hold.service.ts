// The queue of the held applications of a drive (R1-68, design §7, §10, §14; owner answer OQ10 of
// 2026-12-15): the list of the open holds, 1 hold, and the decision of a hold (release or cancel,
// with a reason; assumption A3). Each read is 1 withAudit in the drive
// database with no data change (design §14 point 1); the event of a list read has the limit, the
// page kind and the counts, never a candidate value or the cursor text. An answer has only the
// data of the task: the application numbers, the times, the registration numbers and the names;
// no account UUID, no mobile number, no e-mail address and no date of birth. A database error
// gives 1 log line and 500 with no detail.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { findAccountIdentities, type AccountIdentity } from '@prb/accounts';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import {
  HOLD_OBJECT_TYPE,
  countOpenHolds,
  decideHold,
  findHold,
  listOpenHolds,
  type HoldRow,
  type HoldSide,
  type HoldStatus,
  type HoldTrigger,
} from '@prb/holds';
import { CodedHttpException, LOGGER } from '@prb/http';
import { findStaffById, type StaffAccount } from '@prb/staff';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import {
  DriveNotFoundError,
  DriveNotReadyError,
  type DriveConnectionsHolder,
  type DriveDb,
} from '../application/drive-connections.provider.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { checkReason } from '../duplicate/reason.js';
import { decodeHoldCursor, encodeHoldCursor } from './hold-cursor.js';
import type { HoldListQueryDto } from './hold.dto.js';
import { HOLD_DRIVES } from './tokens.js';

export const DEFAULT_LIMIT = 50;

export interface HoldCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

export interface HoldParty {
  applicationNo: string;
  submittedAt: string; // ISO 8601
  registrationNo: string;
  name: string;
}

export interface HoldItem {
  id: string;
  heldAt: string; // ISO 8601
  trigger: HoldTrigger;
  held: HoldParty;
  valid: HoldParty;
}

export interface HoldPage {
  items: HoldItem[];
  nextCursor: string | null;
  total: number; // the open holds of the drive, all pages
}

export interface HoldView extends HoldItem {
  status: HoldStatus;
  decision:
    | {
        decision: 'release' | 'cancel';
        reason: string;
        decidedAt: string;
        decidedBy: { name: string };
      }
    | { decision: 'lifted'; reason: null; decidedAt: string; decidedBy: null }
    | null;
}

export interface HoldDecisionResult {
  id: string;
  decision: 'release' | 'cancel';
  state: 'submitted' | 'cancelled';
  decidedAt: string; // ISO 8601
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

export function holdNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'hold_not_found');
}

// The hold ID as PostgreSQL stores it (lower case). ParseUUIDPipe of the controller also accepts
// capital letters; the audit event, the answer and the log line use the stored form.
function storedIdOf(pathId: string): string {
  return pathId.toLowerCase();
}

// The registration numbers of the accounts of the holds (the read function of @prb/accounts: no
// SQL on its table here).
async function identitiesOf(
  db: StaffRuntime['db'],
  rows: readonly HoldRow[],
): Promise<Map<string, AccountIdentity>> {
  const ids = [...new Set(rows.flatMap((row) => [row.held.candidateId, row.valid.candidateId]))];
  const found = await findAccountIdentities(db, ids);
  return new Map(found.map((identity) => [identity.id, identity]));
}

function partyOf(side: HoldSide, identities: ReadonlyMap<string, AccountIdentity>): HoldParty {
  const identity = identities.get(side.candidateId);
  if (identity === undefined) throw new Error('hold_account_missing');
  return {
    applicationNo: side.applicationNo,
    submittedAt: side.submittedAt.toISOString(),
    registrationNo: identity.registrationNo,
    name: side.name,
  };
}

function itemOf(row: HoldRow, identities: ReadonlyMap<string, AccountIdentity>): HoldItem {
  return {
    id: row.id,
    heldAt: row.heldAt.toISOString(),
    trigger: row.trigger,
    held: partyOf(row.held, identities),
    valid: partyOf(row.valid, identities),
  };
}

@Injectable()
export class HoldService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(HOLD_DRIVES) private readonly drives: DriveConnectionsHolder,
  ) {}

  // 404 drive_not_found and 400 for a cursor that is changed, broken or of another drive (no
  // audit row). 1 audit event application_hold.list_read with the limit, the page kind and the
  // counts.
  list(call: HoldCall, driveCode: string, query: HoldListQueryDto): Promise<HoldPage> {
    return this.guarded(call, driveCode, async () => {
      const db = await this.driveDb(driveCode);
      const limit = query.limit === undefined ? DEFAULT_LIMIT : Number(query.limit);
      const position =
        query.cursor === undefined ? null : decodeHoldCursor(query.cursor, driveCode);
      if (position === undefined) throw new BadRequestException();
      const context = call.auditOf({
        action: `${HOLD_OBJECT_TYPE}.list_read`,
        objectType: HOLD_OBJECT_TYPE,
      });
      return withAudit(
        db,
        context,
        async (trx): Promise<HoldPage> => {
          const total = await countOpenHolds(trx);
          const rows = await listOpenHolds(trx, {
            limit: limit + 1,
            ...(position === null ? {} : { after: position }),
          });
          const page = rows.slice(0, limit);
          const identities = await identitiesOf(this.runtime.db, page);
          const last = page.at(-1);
          const nextCursor =
            rows.length > limit && last !== undefined
              ? encodeHoldCursor({ driveCode, heldAtText: last.heldAtText, id: last.id })
              : null;
          return { items: page.map((row) => itemOf(row, identities)), nextCursor, total };
        },
        {
          newValue: (result) => ({
            limit,
            page: position === null ? 'first' : 'next',
            returned: result.items.length,
            total: result.total,
          }),
        },
      );
    });
  }

  // 404 drive_not_found, 404 hold_not_found (no audit row). 1 audit event application_hold.read.
  get(call: HoldCall, driveCode: string, pathId: string): Promise<HoldView> {
    const id = storedIdOf(pathId);
    return this.guarded(call, driveCode, async () => {
      const db = await this.driveDb(driveCode);
      const context = call.auditOf({
        action: `${HOLD_OBJECT_TYPE}.read`,
        objectType: HOLD_OBJECT_TYPE,
        objectId: id,
      });
      return withAudit(db, context, async (trx) => {
        const row = await findHold(trx, id);
        if (row === undefined) throw holdNotFound();
        const identities = await identitiesOf(this.runtime.db, [row]);
        return {
          ...itemOf(row, identities),
          status: row.status,
          decision: await this.decisionOf(row),
        };
      });
    });
  }

  // 422 reason_required, 422 reason_too_long, 404 drive_not_found, 404 hold_not_found, 409
  // hold_already_decided (no audit row). The hold row, the application row and the audit event
  // application.hold_decided are 1 transaction (read committed: decideHold waits for the rule key,
  // then sees the committed row). The window of the drive is not read. After the commit: 1 log
  // line with no reason text and no candidate value.
  decide(
    call: HoldCall,
    driveCode: string,
    pathId: string,
    input: { decision: 'release' | 'cancel'; reason?: string | null | undefined },
  ): Promise<HoldDecisionResult> {
    const id = storedIdOf(pathId);
    return this.guarded(call, driveCode, async () => {
      const { decision } = input;
      const checked = checkReason(input.reason);
      if ('error' in checked) throw new CodedHttpException(422, checked.error);
      const { reason } = checked;
      const db = await this.driveDb(driveCode);
      const at = this.runtime.now();
      const state = decision === 'release' ? 'submitted' : 'cancelled';
      const context = call.auditOf({
        action: 'application.hold_decided',
        objectType: HOLD_OBJECT_TYPE,
        objectId: id,
        oldValue: { status: 'open', state: 'held' },
        newValue: { status: decision === 'release' ? 'released' : 'cancelled', state },
        reason,
        reasonRequired: true,
      });
      await withAudit(
        db,
        context,
        async (trx) => {
          const result = await decideHold(trx, {
            holdId: id,
            decision,
            decidedBy: call.actor.id,
            reason,
            now: at,
          });
          if (result === 'not_found') throw holdNotFound();
          if (result === 'already_decided') {
            throw new CodedHttpException(409, 'hold_already_decided');
          }
        },
        { isolationLevel: 'read committed' },
      );
      this.logger.info(
        {
          event: 'hold_decided',
          driveCode,
          holdId: id,
          decision,
          actorId: call.actor.id,
          requestId: call.requestId,
        },
        'hold decided',
      );
      return { id, decision, state, decidedAt: at.toISOString() };
    });
  }

  // The decision of the hold: null for an open hold; the lift has no decider and no reason. The
  // staff ID gives only the name.
  private async decisionOf(row: HoldRow): Promise<HoldView['decision']> {
    if (row.status === 'open' || row.decidedAt === null) return null;
    const decidedAt = row.decidedAt.toISOString();
    if (row.status === 'lifted')
      return { decision: 'lifted', reason: null, decidedAt, decidedBy: null };
    if (row.decidedBy === null || row.decisionReason === null)
      throw new Error('hold_state_invalid');
    const staff = await findStaffById(this.runtime.db, row.decidedBy);
    if (staff === undefined) throw new Error('hold_decider_missing');
    return {
      decision: row.status === 'released' ? 'release' : 'cancel',
      reason: row.decisionReason,
      decidedAt,
      decidedBy: { name: staff.name },
    };
  }

  // The connection of the drive database: 404 drive_not_found when the text is not a drive code
  // (before any query) or the registry has no ready row.
  private async driveDb(driveCode: string): Promise<DriveDb> {
    if (!DRIVE_CODE_PATTERN.test(driveCode)) throw driveNotFound();
    try {
      return await this.drives.get(driveCode);
    } catch (error) {
      if (error instanceof DriveNotFoundError || error instanceof DriveNotReadyError) {
        throw driveNotFound();
      }
      throw error;
    }
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row)
  // and 500 (planner decision D12).
  private async guarded<T>(call: HoldCall, driveCode: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'hold_admin_error',
          ...errorFields(error),
          driveCode: DRIVE_CODE_PATTERN.test(driveCode) ? driveCode : null,
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'hold admin error',
      );
      throw new InternalServerErrorException();
    }
  }
}
