// The changes of the master data in the admin group (R1-107, design §10, §14): add a row, correct
// the names, make a row inactive or active again, and set the commissionerate of a police station.
// Each change is 1 transaction with the actor and the reason: the function of @prb/profile takes
// the lock of the masters, checks the rules and writes; then 1 audit event with the old value that
// was read below the lock (planner decision P5). The lock needs read committed.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { addAuditEvent, withAuditContext } from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import {
  MasterChangeError,
  addMasterRow,
  parentListOf,
  renameMasterRow,
  setMasterActive,
  setPoliceStationUnit,
  type MasterChange,
  type MasterList,
  type MasterRow,
} from '@prb/profile';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import { checkReason } from '../duplicate/reason.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { isCodeOf } from './cursor.js';
import { httpErrorOf, masterNotFound } from './errors.js';
import { guarded, type MasterDataCall } from './guarded.js';
import type {
  ActiveMasterDto,
  AddMasterDto,
  RenameMasterDto,
  UnitMasterDto,
} from './master-data.dto.js';

export interface MasterChangeAnswer {
  row: MasterRow;
}

type ChangeAction = 'master.add' | 'master.rename' | 'master.set_active' | 'master.set_unit';

interface ChangePlan {
  action: ChangeAction;
  list: MasterList;
  code: string;
  reason: string;
  change: (trx: Transaction<unknown>) => Promise<MasterChange>;
  valueOf: (row: MasterRow) => Record<string, unknown>; // the audit value: plain JSON
}

// The SQLSTATE of a lock wait that is longer than lock_timeout. The timeout of the change function
// stays for its transaction, so a later lock can also give it.
const LOCK_NOT_AVAILABLE = '55P03';

function isBusy(error: unknown): boolean {
  if (error instanceof MasterChangeError) return error.code === 'masters_busy';
  return error instanceof Error && 'code' in error && error.code === LOCK_NOT_AVAILABLE;
}

function reasonOf(value: string | null | undefined): string {
  const checked = checkReason(value);
  if ('error' in checked) throw new CodedHttpException(422, checked.error);
  return checked.reason;
}

function checkCode(list: MasterList, code: string): void {
  if (!isCodeOf(list, code)) throw masterNotFound();
}

const addedValueOf = (row: MasterRow): Record<string, unknown> => ({
  list: row.list,
  code: row.code,
  parent: row.parent?.code ?? null,
  commissionerate: row.commissionerate?.code ?? null,
  nameEn: row.nameEn,
  nameBn: row.nameBn,
  active: row.active,
});

@Injectable()
export class MasterDataChangeService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // 400 for a parent of a list with no parent, and for a commissionerate of a row that is not a
  // police station.
  add(call: MasterDataCall, list: MasterList, body: AddMasterDto): Promise<MasterChangeAnswer> {
    return guarded(this.logger, call, () => {
      const reason = reasonOf(body.reason);
      const { code, nameEn, nameBn } = body;
      const parent = body.parent ?? null;
      const commissionerate = body.commissionerate ?? null;
      if (
        (parent !== null && parentListOf(list) === null) ||
        (commissionerate !== null && list !== 'police-stations')
      ) {
        throw new BadRequestException();
      }
      return this.write(call, {
        action: 'master.add',
        list,
        code,
        reason,
        change: (trx) => addMasterRow(trx, list, { code, parent, commissionerate, nameEn, nameBn }),
        valueOf: addedValueOf,
      });
    });
  }

  rename(
    call: MasterDataCall,
    list: MasterList,
    code: string,
    body: RenameMasterDto,
  ): Promise<MasterChangeAnswer> {
    return guarded(this.logger, call, () => {
      const reason = reasonOf(body.reason);
      checkCode(list, code);
      const { nameEn, nameBn, version } = body;
      return this.write(call, {
        action: 'master.rename',
        list,
        code,
        reason,
        change: (trx) => renameMasterRow(trx, list, code, { nameEn, nameBn, version }),
        valueOf: (row) => ({ nameEn: row.nameEn, nameBn: row.nameBn }),
      });
    });
  }

  setActive(
    call: MasterDataCall,
    list: MasterList,
    code: string,
    body: ActiveMasterDto,
  ): Promise<MasterChangeAnswer> {
    return guarded(this.logger, call, () => {
      const reason = reasonOf(body.reason);
      checkCode(list, code);
      const { active, version } = body;
      return this.write(call, {
        action: 'master.set_active',
        list,
        code,
        reason,
        change: (trx) => setMasterActive(trx, list, code, { active, version }),
        valueOf: (row) => ({ active: row.active }),
      });
    });
  }

  setUnit(call: MasterDataCall, code: string, body: UnitMasterDto): Promise<MasterChangeAnswer> {
    return guarded(this.logger, call, () => {
      const list = 'police-stations';
      const reason = reasonOf(body.reason);
      checkCode(list, code);
      const { commissionerate, version } = body;
      return this.write(call, {
        action: 'master.set_unit',
        list,
        code,
        reason,
        change: (trx) => setPoliceStationUnit(trx, code, { commissionerate, version }),
        valueOf: (row) => ({ commissionerate: row.commissionerate?.code ?? null }),
      });
    });
  }

  // 503 masters_busy and 1 log line when the wait for a lock is too long. After the commit: 1 log
  // line, never with the reason or a name.
  private async write(call: MasterDataCall, plan: ChangePlan): Promise<MasterChangeAnswer> {
    const { action, list, code, valueOf } = plan;
    const context = call.auditOf({
      action,
      objectType: 'master',
      objectId: `${list}/${code}`,
      reason: plan.reason,
      reasonRequired: true,
    });
    const fields = { action, accountId: call.actor.id, requestId: call.requestId };
    try {
      const { after } = await withAuditContext(
        this.runtime.db,
        context,
        async (trx) => {
          const change = await plan.change(trx);
          await addAuditEvent(trx, {
            ...context,
            oldValue: change.before === null ? null : valueOf(change.before),
            newValue: valueOf(change.after),
          });
          return change;
        },
        { isolationLevel: 'read committed' },
      );
      this.logger.info(
        { event: 'master_data_changed', ...fields, list, code },
        'master data changed',
      );
      return { row: after };
    } catch (error) {
      if (!isBusy(error)) throw error;
      this.logger.warn({ event: 'master_data_busy', ...fields }, 'master data busy');
      throw httpErrorOf(new MasterChangeError('masters_busy'));
    }
  }
}
