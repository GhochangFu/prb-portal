// The staff lock of a candidate account (R1-116). A lock and an unlock are 1 withAudit each: the write
// of the account and 1 audit event with the reason and the old and the new state. The database is the
// authority: the candidate group reads the lock at each request, so this group sends nothing to the
// sessions of the candidates in Redis. It is not the login delay of R1-46 (account.login_locked). The
// log lines have only IDs, the event name and the name and the code of an error, never the reason.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { ACCOUNT_OBJECT_TYPE, endStaffLock, findStaffLock, setStaffLock } from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import { listReadyDrives, readConfigVersion } from '@prb/drive-config/read';
import { CodedHttpException, LOGGER } from '@prb/http';
import { findStaffNames } from '@prb/staff';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { ContactCall } from '../contact-request/admin/contact-call.js';
import type { ClosingDrive } from '../contact-request/admin/finder.service.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';

// The audit actions.
export const LOCK_ACTIONS = {
  lock: 'account.staff_lock',
  unlock: 'account.staff_unlock',
  read: 'account.staff_lock_read',
} as const;

// An open drive that ends before now plus this time (72 hours) is in the warning: a candidate with a
// locked account cannot submit.
export const CLOSING_SOON_MS = 259_200_000;

export interface LockState {
  candidateId: string;
  registrationNo: string;
  name: string;
  lock: { lockedAt: string; lockedByName: string; reason: string } | null; // lockedAt: ISO 8601
  closingDrives: ClosingDrive[]; // the first end first
}

export interface DriveWindow {
  driveCode: string;
  name: string;
  opensAt: number; // milliseconds
  closesAt: number;
}

// The drives of the warning: open now, and the end is after now and before now plus 72 hours.
export function closingSoon(drives: readonly DriveWindow[], now: Date): ClosingDrive[] {
  const at = now.getTime();
  return drives
    .filter((d) => d.opensAt <= at && d.closesAt > at && d.closesAt < at + CLOSING_SOON_MS)
    .sort((a, b) => a.closesAt - b.closesAt)
    .map(({ driveCode, name, closesAt }) => ({
      driveCode,
      name,
      closesAt: new Date(closesAt).toISOString(),
    }));
}

const notFound = (): CodedHttpException => new CodedHttpException(404, 'candidate_not_found');

@Injectable()
export class CandidateLockService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // `candidateId` in lower case. No account: 404 candidate_not_found, no event. 1 audit event
  // account.staff_lock_read. All reads are in 1 snapshot.
  read(call: ContactCall, candidateId: string): Promise<LockState> {
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: LOCK_ACTIONS.read,
          objectType: ACCOUNT_OBJECT_TYPE,
          objectId: candidateId,
        }),
        async (trx): Promise<LockState> => {
          const account = await findStaffLock(trx, candidateId);
          if (account === undefined) throw notFound();
          const { lock } = account;
          const names = await findStaffNames(trx, lock === null ? [] : [lock.lockedBy]);
          return {
            candidateId: account.id,
            registrationNo: account.registrationNo,
            name: account.name,
            lock:
              lock === null
                ? null
                : {
                    lockedAt: lock.lockedAt.toISOString(),
                    lockedByName: names.get(lock.lockedBy) ?? '',
                    reason: lock.reason,
                  },
            closingDrives: closingSoon(
              await this.driveWindows(trx, call.requestId),
              this.runtime.now(),
            ),
          };
        },
        {
          isolationLevel: 'repeatable read',
          newValue: (state) => ({ locked: state.lock !== null }),
        },
      ),
    );
  }

  // Locks the account. The recent second factor comes first, before any read: 403
  // second_factor_required. The store locks the row: of 2 locks at the same time, 1 wins. 404
  // candidate_not_found, 409 already_locked. No message goes to the candidate.
  lock(call: ContactCall, candidateId: string, reason: string): Promise<void> {
    return this.change(call, candidateId, reason, true, async (trx) => {
      const input = { id: candidateId, staffId: call.actor.id, reason, now: this.runtime.now() };
      const { status } = await setStaffLock(trx, input);
      if (status === 'not_found') throw notFound();
      if (status === 'already_locked') throw new CodedHttpException(409, 'already_locked');
    });
  }

  // Unlocks the account. As lock, with 409 not_locked. The sessions and the password from before the
  // unlock stay ended: the candidate sets a new password.
  unlock(call: ContactCall, candidateId: string, reason: string): Promise<void> {
    return this.change(call, candidateId, reason, false, async (trx) => {
      const { status } = await endStaffLock(trx, { id: candidateId, now: this.runtime.now() });
      if (status === 'not_found') throw notFound();
      if (status === 'not_locked') throw new CodedHttpException(409, 'not_locked');
    });
  }

  private change(
    call: ContactCall,
    candidateId: string,
    reason: string,
    locked: boolean,
    write: (trx: Transaction<unknown>) => Promise<void>,
  ): Promise<void> {
    return this.guarded(call, async () => {
      await call.requireRecentFactor(this.runtime);
      const context = call.auditOf({
        action: locked ? LOCK_ACTIONS.lock : LOCK_ACTIONS.unlock,
        objectType: ACCOUNT_OBJECT_TYPE,
        objectId: candidateId,
        oldValue: { locked: !locked },
        newValue: { locked },
        reason,
        reasonRequired: true,
      });
      await withAudit(this.runtime.db, context, write);
      this.logger.info(
        {
          event: locked ? 'candidate_staff_locked' : 'candidate_staff_unlocked',
          candidateId,
          staffId: call.actor.id,
          requestId: call.requestId,
        },
        locked ? 'candidate staff locked' : 'candidate staff unlocked',
      );
    });
  }

  // The application windows of the published drives. A version that is not readable is left out, with
  // 1 warning line.
  private async driveWindows(
    trx: Transaction<unknown>,
    requestId: string | null,
  ): Promise<DriveWindow[]> {
    const windows: DriveWindow[] = [];
    for (const { driveCode, version } of await listReadyDrives(trx)) {
      const read = await readConfigVersion(trx, driveCode, version);
      if (!read.ok) {
        this.logger.warn(
          { event: 'drive_config_unreadable', driveCode, version, errorCode: read.code, requestId },
          'drive config unreadable',
        );
        continue;
      }
      const { facts } = read;
      windows.push({
        driveCode,
        name: facts.names.en,
        opensAt: Date.parse(facts.opensAtInstant),
        closesAt: Date.parse(facts.closesAtInstant),
      });
    }
    return windows;
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row and no
  // reason) and 500.
  private async guarded<T>(call: ContactCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'candidate_lock_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'candidate lock error',
      );
      throw new InternalServerErrorException();
    }
  }
}
