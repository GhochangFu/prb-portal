// The password change of the own staff account (R1-07, design 16): also the change of the first
// password, which clears password_must_change. A wrong current password counts in the login limit
// of step 1 (R1-46: the subject of the account and the IP address of the request): it writes 1
// audit event staff.password_change_failed and 1 log line, and a try that sets a delay or a lock
// also writes staff.login_locked with { scope, seconds } and the log line staff_login_locked, as
// step 1 of the login does (also when the check fails with an error after the take). A change that the limit refuses verifies the dummy hash (the same hash
// work) and gives 429. A first password after its end is a wrong
// current password. The new password obeys the staff password rules and is not the current
// password. The write changes the hash only when the stored hash is still the hash that the check
// verified, in 1 withAudit with the action staff.password_change (the audit trigger
// writes the marker, never the hash). After the commit the other sessions end and the session of
// the request gets a new token. The trusted devices (R1-70): a valid trust cookie of the account
// is not refused by the account lock in the check of the current password (rule B8); after the
// commit all trusts of the account end, and the device of the request gets a new trust. The log
// lines have the account ID and the request ID only: never a password, a hash, a token or a trust
// value.
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import {
  STAFF_OBJECT_TYPE,
  StaffRuleError,
  checkStaffPassword,
  updateStaffPassword,
  type StaffRuleCode,
} from '@prb/staff';
import type { Logger } from 'pino';
import type { AuditAction } from '../../audit/request-audit.js';
import { auditLockOnce, type LimitTake } from '../../common/login-limit/login-limit.store.js';
import type { StaffRequestState } from '../request.js';
import { staffAccountSubject } from '../session/attempts.store.js';
import { rotateOrEndAll } from '../session/staff-session.store.js';
import { firstPasswordExpired } from '../session/staff-login.service.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';

// The codes of checkStaffPassword. Another code is not an answer of this route: it gives 500.
type PasswordRule = 'password_too_short' | 'password_too_long' | 'password_personal_data';

function isPasswordRule(code: StaffRuleCode): code is PasswordRule {
  return (
    code === 'password_too_short' ||
    code === 'password_too_long' ||
    code === 'password_personal_data'
  );
}

// The stored hash changed between the check and the write: no row changed. The error rolls back
// the audit row too.
class ChangeRefused extends Error {
  override readonly name = 'ChangeRefused';
}

// A step after the committed change failed (500). clearSession: the answer also clears the session
// cookie (the session did not rotate).
export class StaffChangeCommittedError extends InternalServerErrorException {
  constructor(readonly clearSession: boolean) {
    super();
  }
}

@Injectable()
export class StaffPasswordService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // Gives the new session token and the value of the new trust cookie (absent when the trust write
  // failed or was refused), or 'clear' when the rotation was refused or failed (then all
  // sessions of the account ended, and the answer clears the cookie). trustToken: the checked
  // token of the trust cookie of the request (trustOf), if any. Throws CodedHttpException
  // (422 current_password_wrong, password_too_short, password_too_long, password_personal_data,
  // password_same; 429 too_many_requests with Retry-After), UnauthorizedException (401: the stored
  // hash changed meanwhile) and InternalServerErrorException (500).
  change(input: {
    state: StaffRequestState;
    currentPassword: string;
    newPassword: string;
    trustToken?: string;
    auditOf: (action: AuditAction) => AuditContext;
    requestId: string | null;
    ip: string;
  }): Promise<{ token: string; trustValue?: string } | 'clear'> {
    const { account, session } = input.state;
    const fields = { accountId: account.id, requestId: input.requestId };
    return this.guarded(fields, async () => {
      const { db, hasher, now, loginLimit, loginMetrics, loginTrust, sessions } = this.runtime;
      const current = input.currentPassword.normalize('NFC');
      const password = input.newPassword.normalize('NFC');
      const subject = staffAccountSubject(account.id);
      // Rule B8 (R1-70): a valid trust of the account is not refused by the account lock. An
      // error of the check gives 500: the trust never opens a lock on an error.
      const { trustToken } = input;
      const trusted =
        trustToken !== undefined &&
        (await loginTrust.check(trustToken, {
          id: account.id,
          passwordHash: account.passwordHash,
        }));
      // The try is taken before the hash. A refused try verifies the dummy hash, so its time is
      // the time of a wrong current password.
      const take = await loginLimit.take(subject, input.ip, { trusted });
      if (!take.allowed) {
        await hasher.verify(hasher.dummyHash, current);
        this.logger.info({ event: 'staff_login_refused', ...fields }, 'staff login refused');
        loginMetrics.refused();
        throw new CodedHttpException(429, 'too_many_requests', {
          retryAfterSeconds: take.retryAfterSeconds,
        });
      }
      if (take.passedAccountLock === true) {
        this.logger.info(
          { event: 'staff_login_lock_trusted', ...fields },
          'staff login lock trusted',
        );
        loginMetrics.trusted();
      }
      // A first password after its end is refused as a wrong current password, after the same
      // hash work (as at step 1 of the login).
      // The new delays and locks of the take are recorded on each path that does not end in
      // succeed: the wrong current password, and an error after the take (planner decision P6).
      // record.done: the locks are recorded (1 time), or succeed removed them.
      const record = { done: false };
      const recordOnce = async (): Promise<void> => {
        if (record.done) return;
        record.done = true;
        await this.recordLocks(input, take);
      };
      try {
        const verified = await hasher.verify(account.passwordHash, current);
        if (!verified || firstPasswordExpired(account, now())) {
          // The trusted-try limit (R1-70 planner decision P7).
          if (trusted && (await loginTrust.fail(trustToken, account.id))) {
            this.logger.info(
              { event: 'staff_login_trust_revoked', ...fields, by: 'trusted_failures' },
              'staff login trust revoked',
            );
          }
          await this.refuseCurrent(input, recordOnce);
        }
        await loginLimit.succeed(subject, input.ip);
        record.done = true;
      } catch (error) {
        // Best effort: an error of the record is dropped, and the first error goes on. A failed
        // audit write of the wrong current password also comes here, before its record.
        await recordOnce().catch(() => undefined);
        throw error;
      }
      try {
        checkStaffPassword(password, account);
      } catch (error) {
        if (error instanceof StaffRuleError && isPasswordRule(error.code)) {
          throw new CodedHttpException(422, error.code);
        }
        throw error;
      }
      if (await hasher.verify(account.passwordHash, password)) {
        throw new CodedHttpException(422, 'password_same');
      }
      const passwordHash = await hasher.hash(password);
      const context = input.auditOf({
        action: 'staff.password_change',
        objectType: STAFF_OBJECT_TYPE,
        objectId: account.id,
      });
      try {
        await withAudit(db, context, async (trx) => {
          const changed = await updateStaffPassword(trx, {
            id: account.id,
            passwordHash,
            expectedHash: account.passwordHash,
            mustChange: false,
            now: now(),
          });
          if (!changed) throw new ChangeRefused();
        });
      } catch (error) {
        if (error instanceof ChangeRefused) throw new UnauthorizedException();
        throw error;
      }
      const failures: unknown[] = [];
      const rotation = await rotateOrEndAll(sessions, session, failures);
      // All trusts of the account end (R1-70), after the sessions (planner decision P5). Each step
      // runs, also when an earlier step failed.
      let revokeError: { error: unknown } | undefined;
      try {
        await loginTrust.revokeAll(account.id);
        this.logger.info(
          { event: 'staff_login_trust_revoked', ...fields, by: 'password_change' },
          'staff login trust revoked',
        );
      } catch (error) {
        revokeError = { error };
      }
      if (rotation === undefined) {
        // The change is done. The rotation failed: all sessions of the account end.
        this.logger.error(
          { event: 'staff_password_change_error', ...errorFields(failures[0]), ...fields },
          'staff session rotation failed',
        );
      }
      if (revokeError !== undefined) {
        // A failed revoke gives 500: the change is done (changeCommitted), and the binding to the
        // stored hash keeps the old trusts not valid. The answer still clears the session cookie
        // when the session did not rotate.
        this.logger.error(
          {
            event: 'staff_password_change_error',
            ...errorFields(revokeError.error),
            ...fields,
            changeCommitted: true,
          },
          'staff login trust revoke failed',
        );
        throw new StaffChangeCommittedError(rotation === undefined || rotation === 'refused');
      }
      if (rotation === undefined) {
        // The end of all sessions failed too: a session can still be there.
        if (failures.length > 1) throw new InternalServerErrorException();
        return 'clear';
      }
      if (rotation === 'refused') return 'clear';
      // A new trust only for a device that keeps its session.
      const trustValue = await this.issueTrust(account.id, passwordHash, input.requestId);
      return { token: rotation.token, ...(trustValue === undefined ? {} : { trustValue }) };
    });
  }

  // A new trust of the device of the request after the revocation, with the generation now.
  // undefined: no trust cookie (a revocation came after the read, or an error: 1 log line).
  private async issueTrust(
    accountId: string,
    passwordHash: string,
    requestId: string | null,
  ): Promise<string | undefined> {
    const { loginTrust } = this.runtime;
    try {
      const generation = await loginTrust.generation(accountId);
      const made = await loginTrust.create({
        account: { id: accountId, passwordHash },
        generation,
      });
      return made?.value;
    } catch (error) {
      this.logger.error(
        { event: 'staff_login_trust_error', ...errorFields(error), accountId, requestId },
        'staff login trust error',
      );
      return undefined;
    }
  }

  // A wrong current password (its try was taken before the hash): 1 count of prb.login.failures, 1
  // log line and 1 audit event staff.password_change_failed (no data change). For each new delay
  // or lock of the take also the log line staff_login_locked, 1 audit event staff.login_locked
  // with { scope, seconds } and 1 count of prb.login.locks, as at step 1 of the login. Throws 422
  // current_password_wrong, or 500 when a write fails.
  private async refuseCurrent(
    input: {
      state: StaffRequestState;
      auditOf: (action: AuditAction) => AuditContext;
      requestId: string | null;
    },
    recordLocks: () => Promise<void>,
  ): Promise<never> {
    const { db, loginMetrics } = this.runtime;
    const { account } = input.state;
    const fields = { accountId: account.id, requestId: input.requestId };
    this.logger.info(
      { event: 'staff_password_change_failed', ...fields },
      'staff password change failed',
    );
    const failure = { objectType: STAFF_OBJECT_TYPE, objectId: account.id };
    loginMetrics.failure('password');
    await withAudit(db, input.auditOf({ action: 'staff.password_change_failed', ...failure }), () =>
      Promise.resolve(),
    );
    await recordLocks();
    throw new CodedHttpException(422, 'current_password_wrong');
  }

  // For each new delay or lock of the take: the log line staff_login_locked (no IP address) and 1
  // count of prb.login.locks, and 1 audit event staff.login_locked with { scope, seconds } only for
  // the first lock of the account and the scope in the window (auditLockOnce, owner review).
  private async recordLocks(
    input: {
      state: StaffRequestState;
      auditOf: (action: AuditAction) => AuditContext;
      requestId: string | null;
    },
    take: LimitTake,
  ): Promise<void> {
    if (!take.allowed) return;
    const { db, loginLimit, loginMetrics } = this.runtime;
    const { account } = input.state;
    const subject = staffAccountSubject(account.id);
    const fields = { accountId: account.id, requestId: input.requestId };
    for (const lock of take.locks) {
      this.logger.warn(
        { event: 'staff_login_locked', ...fields, scope: lock.scope, seconds: lock.seconds },
        'staff login locked',
      );
      await auditLockOnce(loginLimit, subject, lock.scope, () =>
        withAudit(
          db,
          input.auditOf({
            action: 'staff.login_locked',
            objectType: STAFF_OBJECT_TYPE,
            objectId: account.id,
            newValue: { ...lock },
          }),
          () => Promise.resolve(),
        ),
      );
      loginMetrics.lock(lock.scope);
    }
  }

  // An HttpException goes to the caller. Any other error (the store, Redis, the hasher) gives 1
  // log line (the name and the code of the error) and 500: its message never goes to the error
  // filter.
  private async guarded<T>(
    fields: { accountId: string; requestId: string | null },
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'staff_password_change_error', ...errorFields(error), ...fields },
        'staff password change error',
      );
      throw new InternalServerErrorException();
    }
  }
}
