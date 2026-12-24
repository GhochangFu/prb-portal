// The password change of a candidate with a session (design 16, owner answer Q9). The current
// password uses the counters of the login limit (R1-46) with the subject of the account and the IP
// address of the request: a refused change verifies the dummy hash and gives 429, and each new
// delay or lock of a wrong current password (or of a take whose check then fails with an error)
// writes 1 audit row account.login_locked. A new
// password equal to the current password gives 422 password_same, and an account has at most 3 changes in 1 IST day
// (owner review 2 I1). The write changes the hash only when the stored hash is still the hash that
// a check verified, in withAudit (the audit trigger writes the marker, never the hash); after a
// login rehash the check runs 1 more time on the new hash (gate run 3 G1). After the commit the
// other sessions end, the current session gets a new token, and the password notice (R1-110) goes to
// the mobile number. The trusted devices (R1-70): a valid trust cookie of the account is not refused
// by the account lock in the check of the current password (rule B8); after the commit all trusts
// of the account end, and the current device gets a new trust. The log lines have the account ID,
// the IP address and the request ID only: never a password, a hash, a token or a trust value.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import {
  ACCOUNT_OBJECT_TYPE,
  checkPasswordRules,
  findAccountById,
  normalizePassword,
  updatePasswordHash,
  type CandidateAccount,
} from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { auditContextOf } from '../../audit/request-audit.js';
import { auditLockOnce } from '../../common/login-limit/login-limit.store.js';
import type { TrustAccount } from '../../common/login-trust/login-trust.store.js';
import type { AccountRuntime } from '../account.runtime.js';
import { sendNotices } from '../notices.js';
import { applyPasswordRules } from '../password-rules.js';
import { sessionAccountOf } from '../request.js';
import { accountSubject } from '../session/login-attempts.store.js';
import type { SessionCookieChange } from '../session/session-cookie.js';
import { rotateOrEndAll, type SessionRecord } from '../session/session.store.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';

export interface ChangeInput {
  currentPassword: string;
  newPassword: string;
  // The checked token of the trust cookie of the request (trustTokenOf, R1-70), if any.
  trustToken?: string;
}

// The answer of a change: the session cookie, and the value of the new trust cookie (absent when
// the session was cleared, or the trust write failed or was refused).
export interface ChangeResult {
  session: SessionCookieChange;
  trustValue?: string;
}

// The stored hash changed between the check and the write: no row changed. The cause is a newer
// password, or a login rehash of the same password (a new hash with the settings). The error rolls
// back the audit row too.
class ChangeRefused extends Error {
  override readonly name = 'ChangeRefused';
}

function currentPasswordWrong(): CodedHttpException {
  return new CodedHttpException(422, 'current_password_wrong');
}

@Injectable()
export class PasswordService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // Returns the new session token, or 'clear' when the rotation was refused (the answer clears
  // the cookie), and the new trust value. Throws CodedHttpException: 429 too_many_requests (the day limit or the login
  // lock), 422 current_password_wrong, 422 password_same, 422 password_too_short |
  // password_too_long | password_personal_data.
  change(input: ChangeInput, req: Request): Promise<ChangeResult> {
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { passwordChanges } = this.runtime;
      // The IP address is read first: a bad req.ip (400) stops the change before the commit.
      const ip = clientIpOf(req);
      // The session of an account that is not there ends (401).
      const { token, record, account } = await sessionAccountOf(this.runtime, req);
      // The day limit (owner review 2 I1 (b)) comes after the session and Origin checks of the
      // guard and before the try of the lock and the hash: a limited account runs no hash.
      const place = await passwordChanges.take(account.id);
      if (!place.allowed) {
        throw new CodedHttpException(429, 'too_many_requests', {
          retryAfterSeconds: place.retryAfterSeconds,
        });
      }
      let committed = false;
      let storedHash: string;
      try {
        storedHash = await this.commit(input, req, account, ip);
        committed = true;
      } finally {
        // A change that did not commit (a refusal or an error) gives its place back. An error of
        // the release is not reported: the place comes back at the end of the IST day.
        if (!committed) await place.release().catch(() => undefined);
      }
      return this.afterChange(account, storedHash, { token, record }, ip, requestId);
    });
  }

  // The checks and the write of the change. It resolves only when the change committed, with the
  // new stored hash.
  private async commit(
    input: ChangeInput,
    req: Request,
    account: CandidateAccount,
    ip: string,
  ): Promise<string> {
    const { db, hasher, loginLimit, loginMetrics, loginTrust } = this.runtime;
    const subject = accountSubject(account.id);
    const requestId = requestIdOf(req);
    const current = input.currentPassword.normalize('NFC');
    // Rule B8 (R1-70): a valid trust of the account is not refused by the account lock. An error
    // of the check gives 500: the trust never opens a lock on an error.
    const { trustToken } = input;
    const trusted =
      trustToken !== undefined &&
      (await loginTrust.check(trustToken, {
        id: account.id,
        passwordHash: account.passwordHash,
      }));
    // The try is taken before the hash. A refused change verifies the dummy hash: the same hash
    // work as a check of the current password.
    const take = await loginLimit.take(subject, ip, { trusted });
    if (!take.allowed) {
      await hasher.verify(hasher.dummyHash, current);
      loginMetrics.refused();
      this.logger.info(
        { event: 'login_refused', accountId: account.id, requestId },
        'login refused',
      );
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: take.retryAfterSeconds,
      });
    }
    if (take.passedAccountLock === true) {
      this.logger.info(
        { event: 'login_lock_trusted', accountId: account.id, requestId },
        'login lock trusted',
      );
      loginMetrics.trusted();
    }
    // The new delays and locks of the take are recorded on each path that does not end in
    // succeed: the wrong current password, and an error after the take (planner decision P6).
    let settled = false;
    const record = async (): Promise<void> => {
      // For each new delay or lock: 1 log line, 1 count and at most 1 audit row.
      for (const { scope, seconds } of take.locks) {
        this.logger.warn(
          { event: 'login_locked', accountId: account.id, scope, seconds, requestId },
          'login locked',
        );
        const context = auditContextOf(req, {
          action: 'account.login_locked',
          objectType: ACCOUNT_OBJECT_TYPE,
          objectId: account.id,
          newValue: { scope, seconds },
        });
        // At most 1 audit row for the subject and the scope in the window (owner review).
        await auditLockOnce(loginLimit, subject, scope, () =>
          withAudit(db, context, () => Promise.resolve()),
        );
        loginMetrics.lock(scope);
      }
    };
    try {
      const verified = await hasher.verify(account.passwordHash, current);
      if (!verified) {
        loginMetrics.failure('password');
        // The trusted-try limit (R1-70 planner decision P7).
        if (trusted && (await loginTrust.fail(trustToken, account.id))) {
          this.logger.info(
            {
              event: 'login_trust_revoked',
              accountId: account.id,
              by: 'trusted_failures',
              requestId,
            },
            'login trust revoked',
          );
        }
        settled = true;
        await record();
        throw currentPasswordWrong();
      }
      await loginLimit.succeed(subject, ip);
      settled = true;
    } catch (error) {
      // Best effort: an error of the record is dropped, and the first error goes on.
      if (!settled) await record().catch(() => undefined);
      throw error;
    }
    // The new password is not the current password (owner review 2 I1 (a)): the NFC forms are
    // compared after the check of the current password and before the rules and the hash.
    if (input.newPassword.normalize('NFC') === current) {
      throw new CodedHttpException(422, 'password_same');
    }

    const password = applyPasswordRules(() => {
      const normal = normalizePassword(input.newPassword);
      checkPasswordRules(normal, account);
      return normal;
    });
    const passwordHash = await hasher.hash(password);
    if (await this.write(req, account, passwordHash, account.passwordHash)) return passwordHash;
    // The stored hash changed after the check (gate run 3 G1). A login rehash of the same password
    // also changes it: the account is read again, and when the given current password verifies
    // against the new stored hash, the write runs 1 more time with that hash as the expected hash.
    const fresh = await findAccountById(db, account.id);
    if (
      fresh !== undefined &&
      (await hasher.verify(fresh.passwordHash, current)) &&
      (await this.write(req, account, passwordHash, fresh.passwordHash))
    ) {
      return passwordHash;
    }
    // The given current password is no longer the stored one (a newer password won). No try is
    // counted.
    throw currentPasswordWrong();
  }

  // The write of the new hash, in withAudit, only when the stored hash is still `expected`, and
  // only with no lock and no unlock (R1-116) after the first read of the account. Gives false when no
  // row changed (the audit row rolls back too).
  private async write(
    req: Request,
    account: CandidateAccount,
    passwordHash: string,
    expected: string,
  ): Promise<boolean> {
    const { db, now } = this.runtime;
    const context = auditContextOf(req, {
      action: 'account.password_change',
      objectType: ACCOUNT_OBJECT_TYPE,
      objectId: account.id,
    });
    try {
      await withAudit(db, context, async (trx) => {
        const changed = await updatePasswordHash(trx, {
          id: account.id,
          passwordHash,
          now: now(),
          expected: { passwordHash: expected, accessEndedAt: account.access.endedAt },
          setChangedAt: true,
        });
        // An unlock with a late clock keeps the end of the access.
        if (!changed || account.access.locked) throw new ChangeRefused();
      });
      return true;
    } catch (error) {
      if (error instanceof ChangeRefused) return false;
      throw error;
    }
  }

  // The steps after the commit (owner answer Q9): the other sessions end and the current session
  // gets a new token, all trusts of the account end (R1-70, after the sessions: planner decision
  // P5), the current device gets a new trust, the notice, the log line. Each step runs, also when
  // an earlier step fails. When the rotation fails, all sessions of the account end. A refused rotation (a password reset
  // ended the current session first, item gate run 4 G5) gives 1 log line session_rotate_refused
  // and the normal answer with a cleared cookie: the change is done. A failure gives 1 log line
  // password_change_failed with changeCommitted true (the error of the first failed step) and
  // InternalServerErrorException (500), with no new token. The field is not passwordChanged: the
  // logger hides each key that contains "password".
  private async afterChange(
    account: CandidateAccount,
    storedHash: string,
    session: { token: string; record: SessionRecord },
    ip: string,
    requestId: string | null,
  ): Promise<ChangeResult> {
    const { sessions, loginTrust } = this.runtime;
    const failures: unknown[] = [];
    const rotation = await rotateOrEndAll(sessions, session, failures);
    if (rotation === 'refused') {
      this.logger.info(
        { event: 'session_rotate_refused', accountId: account.id, requestId },
        'session rotate refused',
      );
    }
    let revoked = false;
    try {
      await loginTrust.revokeAll(account.id);
      revoked = true;
      this.logger.info(
        { event: 'login_trust_revoked', accountId: account.id, by: 'password_change', requestId },
        'login trust revoked',
      );
    } catch (error) {
      failures.push(error);
    }
    // A new trust only for a device that keeps its session.
    const trustValue =
      revoked && rotation !== undefined && rotation !== 'refused'
        ? await this.issueTrust({ id: account.id, passwordHash: storedHash }, requestId)
        : undefined;
    await sendNotices(
      this.runtime,
      this.logger,
      [
        {
          templateCode: 'account_password_changed_sms',
          channel: 'sms',
          recipient: account.mobile,
          variables: { registrationNumber: account.registrationNo },
          purpose: 'account_security_notice',
        },
      ],
      requestId,
    );
    this.logger.info(
      { event: 'password_changed', accountId: account.id, ip, requestId },
      'password changed',
    );
    if (rotation === undefined || failures.length > 0) {
      this.logger.error(
        {
          event: 'password_change_failed',
          ...errorFields(failures[0]),
          changeCommitted: true,
          requestId,
        },
        'password change failed',
      );
      throw new InternalServerErrorException();
    }
    return {
      session: rotation === 'refused' ? 'clear' : rotation,
      ...(trustValue === undefined ? {} : { trustValue }),
    };
  }

  // A new trust of the current device after the revocation, with the generation now. undefined:
  // no trust cookie (a revocation came after the read, or an error: 1 log line).
  private async issueTrust(
    account: TrustAccount,
    requestId: string | null,
  ): Promise<string | undefined> {
    const { loginTrust } = this.runtime;
    try {
      const generation = await loginTrust.generation(account.id);
      return (await loginTrust.create({ account, generation }))?.value;
    } catch (error) {
      this.logger.error(
        { event: 'login_trust_error', ...errorFields(error), accountId: account.id, requestId },
        'login trust error',
      );
      return undefined;
    }
  }

  // Runs work. An error of Redis, of the store or of the hasher gives 1 log line
  // password_change_failed (the name and the code of the error) and InternalServerErrorException
  // (500): its message never goes to the error filter.
  private async guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'password_change_failed', ...errorFields(error), requestId },
        'password change failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
