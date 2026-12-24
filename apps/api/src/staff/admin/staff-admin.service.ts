// The management of the staff accounts (R1-07, design 10 and 14, permission staff.manage): the
// list, 1 account (with its login lock, R1-46), create, disable and enable, the role, the grants,
// the 2FA reset and the login unlock (R1-46). The 2FA reset also ends all trusted devices of the
// account (R1-70). The login unlock and the 2FA reset clear the login
// lock in Redis after 1 audit event staff.login_unlock: a failed audit write keeps the lock. R1-07 has no
// password reset (design §16 asks for an OTP; plan Q3). Each change is 1 withAudit transaction
// with the actor context of the super admin and a reason. Each check that reads a row for a
// decision is inside that transaction, and a refusal is an error that rolls back: a refused request
// writes no row and no audit row. Each read (the list, 1 account) is 1 withAudit with no data
// change (design §14 point 1). A view has no hash, no secret and no recovery code.
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { countOpenOf } from '@prb/contact-requests';
import { CodedHttpException, LOGGER, type HttpErrorCode } from '@prb/http';
import {
  STAFF_OBJECT_TYPE,
  StaffConflictError,
  StaffRuleError,
  StaffStoreError,
  UNKNOWN_DRIVE_CONSTRAINT,
  activeGrants,
  activeGrantsOf,
  checkGrant,
  clearTotp,
  countUsableSuperAdmins,
  findGrant,
  findStaffById,
  insertGrant,
  insertStaffAccount,
  isStaffRole,
  listStaff,
  lockSuperAdmins,
  newFirstPassword,
  normalizeStaffEmail,
  normalizeStaffName,
  revokeGrant,
  updateStaffRole,
  updateStaffStatus,
  type StaffAccount,
  type StaffGrant,
  type StaffRole,
  type StaffStatus,
} from '@prb/staff';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../../audit/request-audit.js';
import { staffAccountSubject } from '../session/attempts.store.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';

export interface StaffPermissionView {
  grantId: string;
  code: string;
  driveCode: string | null; // null: a grant with no drive (duplicate.check, R1-08)
  boardCode: string | null;
  venueCode: string | null;
}

// The login lock of 1 account (R1-46): the longest rest of the account lock of step 1, of the
// delays of step 1 for 1 IP address and of the lock of the second factor (rounded up), and the sum
// of the 2 counts in their windows. A delay of 1 IP address alone shows in lockedSeconds (owner
// review of 2026-12-16), so the unlock clears it.
export interface LoginLockView {
  lockedSeconds: number;
  failures: number;
}

export interface StaffView {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  status: StaffStatus;
  totpEnabled: boolean;
  passwordMustChange: boolean;
  firstPasswordExpiresAt: string | null; // null: the account has no first password (R1-106)
  permissions: StaffPermissionView[];
}

// openContactRequests: the open contact change requests of the account. A disable ends them (the
// trigger of the migration 0035, R1-115).
export type StaffDetailView = StaffView & {
  loginLock: LoginLockView;
  openContactRequests: number;
};

// The caller of a change or a read: the account that StaffGuard read for this request, the
// builder of the audit context of the request (auditContextOf) and the request ID (for the log).
export interface AdminCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

// The role of the target changed between the first read and the transaction: the change runs
// again with the new role.
class StaleTarget extends Error {
  override readonly name = 'StaleTarget';
}

// The number of runs of a role change when the role of the target changes at the same time.
const ROLE_CHANGE_RUNS = 3;

function refused(status: number, code: HttpErrorCode): CodedHttpException {
  return new CodedHttpException(status, code);
}

const staffNotFound = (): CodedHttpException => refused(404, 'staff_not_found');
const grantNotFound = (): CodedHttpException => refused(404, 'grant_not_found');
const noChange = (): CodedHttpException => refused(409, 'no_change');

// The reason of a change: not given or only white space gives 422 reason_required.
function reasonOf(reason: string | undefined): string {
  if (reason === undefined || reason.trim() === '') throw refused(422, 'reason_required');
  return reason;
}

// The last_super_admin check protects only a super admin that can log in: active, and no first
// password or a first password that has not ended (the rule of countUsableSuperAdmins). A super
// admin whose first password ended can be disabled or changed.
function isUsableSuperAdmin(account: StaffAccount, at: Date): boolean {
  return (
    account.role === 'super_admin' &&
    account.status === 'active' &&
    (account.firstPasswordExpiresAt === null || account.firstPasswordExpiresAt > at)
  );
}

// A super admin never changes the own account.
function notSelf(call: AdminCall, id: string): void {
  if (call.actor.id === id) throw refused(409, 'self_change_refused');
}

function permissionOf(grant: StaffGrant): StaffPermissionView {
  return {
    grantId: grant.id,
    code: grant.code,
    driveCode: grant.driveCode,
    boardCode: grant.boardCode,
    venueCode: grant.venueCode,
  };
}

function viewOf(account: StaffAccount, grants: readonly StaffGrant[]): StaffView {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    status: account.status,
    totpEnabled: account.totpEnabledAt !== null,
    passwordMustChange: account.passwordMustChange,
    firstPasswordExpiresAt: account.firstPasswordExpiresAt?.toISOString() ?? null,
    permissions: grants.filter((grant) => grant.accountId === account.id).map(permissionOf),
  };
}

@Injectable()
export class StaffAdminService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The reads run in 1 withAudit with no data change: 1 audit event staff.list_read.
  list(call: AdminCall): Promise<StaffView[]> {
    return this.guarded(call, async () => {
      const context = call.auditOf({ action: 'staff.list_read', objectType: STAFF_OBJECT_TYPE });
      return withAudit(this.runtime.db, context, async (trx) => {
        const accounts = await listStaff(trx);
        const grants = await activeGrants(trx);
        return accounts.map((account) => viewOf(account, grants));
      });
    });
  }

  // 404 staff_not_found (no audit row). The reads run in 1 withAudit with no data change: 1 audit
  // event staff.read with the target as the object. The view has the number of the open contact
  // change requests of the account (R1-115). Then the login lock from Redis (R1-46).
  get(call: AdminCall, id: string): Promise<StaffDetailView> {
    return this.guarded(call, async () => {
      const context = call.auditOf({
        action: 'staff.read',
        objectType: STAFF_OBJECT_TYPE,
        objectId: id,
      });
      const view = await withAudit(this.runtime.db, context, async (trx) => {
        const account = await findStaffById(trx, id);
        if (account === undefined) throw staffNotFound();
        return {
          ...viewOf(account, await activeGrantsOf(trx, id)),
          openContactRequests: await countOpenOf(trx, id, this.runtime.now()),
        };
      });
      return { ...view, loginLock: await this.loginLockOf(id) };
    });
  }

  // 400 (a bad e-mail or name), 409 staff_email_taken, 422 invalid_role, 422 reason_required.
  create(
    call: AdminCall,
    input: { email: string; name: string; role: string; reason?: string },
  ): Promise<{ id: string; initialPassword: string; firstPasswordExpiresAt: string }> {
    return this.guarded(call, async () => {
      const reason = reasonOf(input.reason);
      let email: string;
      let name: string;
      try {
        email = normalizeStaffEmail(input.email);
        name = normalizeStaffName(input.name);
      } catch (error) {
        if (error instanceof StaffRuleError) throw new BadRequestException();
        throw error;
      }
      const role = input.role;
      if (!isStaffRole(role)) throw refused(422, 'invalid_role');
      const { db, hasher, now } = this.runtime;
      const id = randomUUID();
      const initialPassword = newFirstPassword();
      const at = now();
      const firstPasswordExpiresAt = this.firstPasswordEnd(at);
      const passwordHash = await hasher.hash(initialPassword);
      const context = call.auditOf({
        action: 'staff.create',
        objectType: STAFF_OBJECT_TYPE,
        objectId: id,
        newValue: { email, name, role },
        reason,
        reasonRequired: true,
      });
      try {
        await withAudit(db, context, (trx) =>
          insertStaffAccount(trx, {
            id,
            email,
            name,
            role,
            passwordHash,
            firstPasswordExpiresAt,
            now: at,
          }),
        );
      } catch (error) {
        if (error instanceof StaffConflictError) throw refused(409, 'staff_email_taken');
        throw error;
      }
      return { id, initialPassword, firstPasswordExpiresAt: firstPasswordExpiresAt.toISOString() };
    });
  }

  // 404, 409 self_change_refused, 409 no_change, 409 last_super_admin, 409 staff_email_taken (an
  // enable when another active account has the e-mail), 422 reason_required. A disable ends each
  // session of the account, and a trigger ends its open contact change requests in the same
  // transaction (R1-115).
  setStatus(
    call: AdminCall,
    id: string,
    to: StaffStatus,
    reason?: string,
  ): Promise<{ status: StaffStatus }> {
    return this.guarded(call, async () => {
      notSelf(call, id);
      const why = reasonOf(reason);
      const { db, now } = this.runtime;
      const from: StaffStatus = to === 'disabled' ? 'active' : 'disabled';
      const context = call.auditOf({
        action: to === 'disabled' ? 'staff.disable' : 'staff.enable',
        objectType: STAFF_OBJECT_TYPE,
        objectId: id,
        oldValue: { status: from },
        newValue: { status: to },
        reason: why,
        reasonRequired: true,
      });
      const change = () =>
        withAudit(db, context, async (trx) => {
          await lockSuperAdmins(trx);
          const target = await this.target(trx, id);
          if (target.status === to) throw noChange();
          if (
            to === 'disabled' &&
            isUsableSuperAdmin(target, now()) &&
            (await countUsableSuperAdmins(trx, now())) <= 1
          ) {
            throw refused(409, 'last_super_admin');
          }
          let changed: boolean;
          try {
            changed = await updateStaffStatus(trx, { id, from, to, now: now() });
          } catch (error) {
            // An enable when another active account has the same e-mail.
            if (error instanceof StaffConflictError) throw refused(409, 'staff_email_taken');
            throw error;
          }
          if (!changed) throw new Error('staff_status_not_changed');
        });
      if (to === 'disabled') await this.thenEndSessions(id, change);
      else await change();
      return { status: to };
    });
  }

  // 404, 409 self_change_refused, 409 no_change, 409 grants_exist, 409 last_super_admin, 422
  // invalid_role, 422 reason_required. The sessions stay: the guard reads the role at each request.
  // Only a change to vle_operator ends each session of the account after the commit (design §5.1:
  // that role has no session in the admin group).
  changeRole(call: AdminCall, id: string, role: string, reason?: string): Promise<void> {
    return this.guarded(call, async () => {
      notSelf(call, id);
      const why = reasonOf(reason);
      if (!isStaffRole(role)) throw refused(422, 'invalid_role');
      for (let run = 0; run < ROLE_CHANGE_RUNS; run += 1) {
        try {
          const change = () => this.changeRoleOnce(call, id, role, why);
          if (role === 'vle_operator') await this.thenEndSessions(id, change);
          else await change();
          return;
        } catch (error) {
          if (!(error instanceof StaleTarget)) throw error;
        }
      }
      throw new Error('staff_role_changed_meanwhile');
    });
  }

  // 404, 409 grant_exists, 422 (the refusal of the catalogue), 422 unknown_drive, 422
  // reason_required. No driveCode is a grant with no drive: the catalogue allows it only for a
  // code whose only scope is `all` (duplicate.check), else scope_not_allowed.
  grant(
    call: AdminCall,
    id: string,
    input: {
      code: string;
      driveCode?: string | null;
      boardCode?: string | null;
      venueCode?: string | null;
      reason?: string;
    },
  ): Promise<{ grantId: string }> {
    return this.guarded(call, async () => {
      const reason = reasonOf(input.reason);
      const { db, now } = this.runtime;
      const grantId = randomUUID();
      const scope = {
        driveCode: input.driveCode ?? null,
        boardCode: input.boardCode ?? null,
        venueCode: input.venueCode ?? null,
      };
      const context = call.auditOf({
        action: 'staff.permission_grant',
        objectType: STAFF_OBJECT_TYPE,
        objectId: id,
        newValue: { grantId, code: input.code, ...scope },
        reason,
        reasonRequired: true,
      });
      try {
        await withAudit(db, context, async (trx) => {
          // The same lock as a role change: a grant and a role change of 1 account do not mix.
          await lockSuperAdmins(trx);
          const target = await this.target(trx, id);
          const refusal = checkGrant(target.role, input.code, scope);
          if (refusal !== null) throw refused(422, refusal);
          await insertGrant(trx, {
            id: grantId,
            accountId: id,
            code: input.code,
            ...scope,
            now: now(),
          });
        });
      } catch (error) {
        if (error instanceof StaffConflictError) throw refused(409, 'grant_exists');
        if (error instanceof StaffStoreError && error.constraint === UNKNOWN_DRIVE_CONSTRAINT) {
          throw refused(422, 'unknown_drive');
        }
        throw error;
      }
      return { grantId };
    });
  }

  // 404 grant_not_found (no grant, a grant of another account, or a revoked grant), 422
  // reason_required. The row stays, with revoked_at set.
  revoke(call: AdminCall, id: string, grantId: string, reason?: string): Promise<void> {
    return this.guarded(call, async () => {
      const why = reasonOf(reason);
      const { db, now } = this.runtime;
      const found = await findGrant(db, grantId);
      if (found === undefined || found.accountId !== id || found.revokedAt !== null) {
        throw grantNotFound();
      }
      const context = call.auditOf({
        action: 'staff.permission_revoke',
        objectType: STAFF_OBJECT_TYPE,
        objectId: id,
        oldValue: permissionOf(found),
        reason: why,
        reasonRequired: true,
      });
      await withAudit(db, context, async (trx) => {
        if (!(await revokeGrant(trx, { id: grantId, accountId: id, now: now() }))) {
          throw grantNotFound();
        }
      });
    });
  }

  // 404, 409 self_change_refused, 409 no_change (no 2FA), 422 reason_required. The secret, the
  // recovery codes and the stored TOTP step go, and each session and each trusted device of the
  // account ends (also at a 409 no_change: see thenEndSessions). The password does not change.
  resetTotp(call: AdminCall, id: string, reason?: string): Promise<void> {
    return this.guarded(call, async () => {
      notSelf(call, id);
      const why = reasonOf(reason);
      const { db, now } = this.runtime;
      const context = call.auditOf({
        action: 'staff.totp_reset',
        objectType: STAFF_OBJECT_TYPE,
        objectId: id,
        reason: why,
        reasonRequired: true,
      });
      try {
        await this.thenEndSessions(id, () =>
          withAudit(db, context, async (trx) => {
            const target = await this.target(trx, id);
            if (target.totpSecretEnc === null && target.totpEnabledAt === null) throw noChange();
            if (!(await clearTotp(trx, { id, now: now() }))) {
              throw new Error('staff_totp_not_cleared');
            }
          }),
        );
      } catch (error) {
        // 409 no_change (the 2FA is already gone, after all checks): the trusted devices still end
        // (an end can run again), so a retry repairs an end that failed after the commit. No new
        // audit event: it repeats the end of a reset that has its audit row. An error gives 500.
        if (error instanceof CodedHttpException && error.code === 'no_change') {
          await this.endTrusts(call, id);
        }
        throw error;
      }
      // The next enrolment starts with no stored TOTP step of the old secret.
      await this.runtime.totpSteps.clear(id);
      // All trusted devices of the account end (R1-70), after the sessions (planner decision P5).
      // The 2FA reset keeps the password hash, so the binding to the hash would not end them.
      await this.endTrusts(call, id);
      // A new 2FA also clears the login lock (R1-46), with 1 audit event when a lock or a count
      // was there.
      const before = await this.loginLockOf(id);
      if (before.failures > 0 || before.lockedSeconds > 0) {
        await this.clearLoginLock(call, id, before, { by: 'totp_reset' }, why);
      }
    });
  }

  // 409 self_change_refused, 422 reason_required, 404, 409 no_change (no count and no lock, or
  // another unlock of the account runs now). 1 audit event staff.login_unlock, then the account
  // counter, each delay of 1 IP address (the epoch) and the second-factor lock are cleared.
  loginUnlock(call: AdminCall, id: string, reason?: string): Promise<void> {
    return this.guarded(call, async () => {
      notSelf(call, id);
      const why = reasonOf(reason);
      if ((await findStaffById(this.runtime.db, id)) === undefined) throw staffNotFound();
      const claim = await this.runtime.loginLimit.claimUnlock(staffAccountSubject(id));
      if (claim === undefined) throw noChange();
      try {
        const before = await this.loginLockOf(id);
        if (before.failures === 0 && before.lockedSeconds === 0) throw noChange();
        await this.clearLoginLock(call, id, before, { by: 'unlock' }, why);
      } finally {
        await claim.release().catch(() => undefined);
      }
    });
  }

  // The audit event staff.login_unlock first (planner decision P7: an error keeps the lock), then
  // the clear in Redis and 1 log line (no reason text).
  private async clearLoginLock(
    call: AdminCall,
    id: string,
    before: LoginLockView,
    newValue: { by: 'unlock' | 'totp_reset' },
    reason: string,
  ): Promise<void> {
    const { db, loginLimit, secondFactorTries } = this.runtime;
    const context = call.auditOf({
      action: 'staff.login_unlock',
      objectType: STAFF_OBJECT_TYPE,
      objectId: id,
      oldValue: { ...before },
      newValue,
      reason,
      reasonRequired: true,
    });
    await withAudit(db, context, () => Promise.resolve());
    const subject = staffAccountSubject(id);
    await loginLimit.unlockAll(subject);
    await secondFactorTries.clear(subject);
    this.logger.info(
      {
        event: 'staff_login_unlock',
        accountId: call.actor.id,
        targetId: id,
        requestId: call.requestId,
      },
      'staff login unlock',
    );
  }

  private async changeRoleOnce(
    call: AdminCall,
    id: string,
    role: StaffRole,
    reason: string,
  ): Promise<void> {
    const { db, now } = this.runtime;
    // The old role is the value of the audit event: read it first, and check it again in the
    // transaction.
    const first = await findStaffById(db, id);
    if (first === undefined) throw staffNotFound();
    const context = call.auditOf({
      action: 'staff.role_change',
      objectType: STAFF_OBJECT_TYPE,
      objectId: id,
      oldValue: { role: first.role },
      newValue: { role },
      reason,
      reasonRequired: true,
    });
    await withAudit(db, context, async (trx) => {
      await lockSuperAdmins(trx);
      const target = await this.target(trx, id);
      if (target.role !== first.role) throw new StaleTarget();
      if (target.role === role) throw noChange();
      if ((await activeGrantsOf(trx, id)).length > 0) throw refused(409, 'grants_exist');
      if (isUsableSuperAdmin(target, now()) && (await countUsableSuperAdmins(trx, now())) <= 1) {
        throw refused(409, 'last_super_admin');
      }
      if (!(await updateStaffRole(trx, { id, from: target.role, to: role, now: now() }))) {
        throw new StaleTarget();
      }
    });
  }

  // Runs a change, then ends each session of the account. A change that is already done (409
  // no_change) can be the retry of a request whose end of the sessions failed after the commit
  // (500): the sessions end before the 409, so a retry always ends them.
  private async thenEndSessions(id: string, change: () => Promise<void>): Promise<void> {
    try {
      await change();
    } catch (error) {
      if (error instanceof CodedHttpException && error.code === 'no_change') {
        await this.runtime.sessions.endAll(id);
      }
      throw error;
    }
    await this.runtime.sessions.endAll(id);
  }

  // All trusted devices of the account end (R1-70), with 1 log line.
  private async endTrusts(call: AdminCall, id: string): Promise<void> {
    await this.runtime.loginTrust.revokeAll(id);
    this.logger.info(
      {
        event: 'staff_login_trust_revoked',
        accountId: call.actor.id,
        targetId: id,
        by: 'totp_reset',
        requestId: call.requestId,
      },
      'staff login trust revoked',
    );
  }

  // The login lock of the account: the account counter of step 1, the pair delays of step 1 (of
  // each IP address) and the second factor. lockedSeconds is the longest rest of the 3 (R1-46 owner
  // review: a pair delay alone shows, and the unlock clears it).
  private async loginLockOf(id: string): Promise<LoginLockView> {
    const subject = staffAccountSubject(id);
    const a = await this.runtime.loginLimit.state(subject);
    const delayed = await this.runtime.loginLimit.delayedSeconds(subject);
    const b = await this.runtime.secondFactorTries.state(subject);
    return {
      lockedSeconds: Math.max(a.lockedSeconds, delayed, b.lockedSeconds),
      failures: a.failures + b.failures,
    };
  }

  // The end of a first password made at `at`.
  private firstPasswordEnd(at: Date): Date {
    return new Date(at.getTime() + this.runtime.config.firstPasswordTtlSeconds * 1000);
  }

  // The target account in the transaction, else 404 staff_not_found.
  private async target(trx: Transaction<unknown>, id: string): Promise<StaffAccount> {
    const target = await findStaffById(trx, id);
    if (target === undefined) throw staffNotFound();
    return target;
  }

  // An HttpException goes to the caller. Any other error gives 1 log line (the name and the code
  // of the error) and 500: its message never goes to the error filter.
  private async guarded<T>(call: AdminCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'staff_admin_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'staff admin error',
      );
      throw new InternalServerErrorException();
    }
  }
}
