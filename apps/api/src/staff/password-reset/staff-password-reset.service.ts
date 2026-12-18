// The staff password reset with an OTP to the staff e-mail (R1-45, design 16). The answers do not
// show whether an e-mail has an account that can reset (Review Focus 5): each allowed request does
// the same work (1 take of the limit, 1 read of the account, 1 OTP state, 1 audit row) and gives the
// same body ACC. The OTP service sends a code only to an account that the staff recipient directory
// accepts (active, not vle_operator, an active 2FA); for each other e-mail it makes a decoy state.
// The complete checks the token before the rules with the data of the account. It ends all
// sessions and all trusted devices (R1-70) before the write, so that a failure never leaves them
// valid after a changed password (lead review). Then 1 transaction changes the hash and uses the
// token (the token stays when the write fails). After the commit it ends the sessions and the
// trusts again (with tries again: a login in the short time before the commit), clears the login
// limit and the second-factor lock of the account (R1-46 and owner answer Q6: 1 audit row
// staff.login_unlock when a delay, a lock or a count was there) and the 2 reset limit sets of the
// e-mail, and adds the security notice. The reset never makes a session: the next sign-in still
// asks the second factor.
// The log lines and the audit rows have the account ID and the request ID only: never the e-mail,
// a code, a token, a password or a hash.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  addAuditEvent,
  errorFields,
  withAudit,
  withAuditContext,
  type AuditContext,
} from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import {
  STAFF_OBJECT_TYPE,
  StaffRuleError,
  checkStaffPassword,
  findStaffByEmail,
  updateStaffPassword,
  type StaffAccount,
  type StaffRuleCode,
} from '@prb/staff';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { anonymousAuditContextOf } from '../../audit/request-audit.js';
import { sendNotices } from '../../account/notices.js';
import { staffAccountSubject } from '../session/attempts.store.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import { resetEmail, resetSubject } from './reset-subject.js';
import { canResetStaffPassword } from './staff-directory.js';

// The tries of each end step after the commit (lead review).
const AFTER_COMMIT_TRIES = 3;

// The answer of each allowed request (the body ACC).
export interface ResetOtpAccepted {
  status: 'accepted';
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface ResetVerified {
  verified: true;
  verificationToken: string;
}

// The result word of the audit row and of the log line: sent (a code went to the queue), limited
// (an OTP limit of R1-05 refused the code), not_allowed (the account cannot reset) or no_account.
export type ResetRequestResult = 'sent' | 'limited' | 'not_allowed' | 'no_account';

export interface CompleteInput {
  email: string;
  verificationToken: string;
  newPassword: string;
}

const PURPOSE = 'staff_password_reset';
const CHANNEL = 'email';

// The codes of checkStaffPassword that are an answer of the complete (422).
type PasswordRule = 'password_too_short' | 'password_too_long' | 'password_personal_data';

function isPasswordRule(code: StaffRuleCode): code is PasswordRule {
  return (
    code === 'password_too_short' ||
    code === 'password_too_long' ||
    code === 'password_personal_data'
  );
}

// checkStaffPassword with 422 for a refused rule. identity: the e-mail and the name of the
// account, or empty texts for the length rules only.
function applyStaffPasswordRules(password: string, identity: { email: string; name: string }) {
  try {
    checkStaffPassword(password, identity);
  } catch (error) {
    if (error instanceof StaffRuleError && isPasswordRule(error.code)) {
      throw new CodedHttpException(422, error.code);
    }
    throw error;
  }
}

// The stored hash changed between the read and the write (another reset or a password change): no
// row changed. The error rolls back the audit row too.
class ResetRefused extends Error {
  override readonly name = 'ResetRefused';
}

function verificationInvalid(): CodedHttpException {
  return new CodedHttpException(422, 'verification_invalid');
}

// The normal form of the e-mail of a body, else 400 before any work.
function emailOf(text: string): string {
  const email = resetEmail(text);
  if (email === undefined) throw new BadRequestException();
  return email;
}

@Injectable()
export class StaffPasswordResetService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The request of a code. A take that the reset limit refuses gives 429 with Retry-After for each
  // e-mail, with no audit row and no OTP state. Throws BadRequestException (400) and
  // CodedHttpException (429 too_many_requests).
  requestOtp(emailText: string, req: Request): Promise<ResetOtpAccepted> {
    const email = emailOf(emailText);
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { config, otpConfig, resetRequestLimit, db, otp } = this.runtime;
      const ip = clientIpOf(req);
      const take = await resetRequestLimit.take(resetSubject(config.sessionHmacKey, email), ip);
      if (!take.allowed) {
        throw new CodedHttpException(429, 'too_many_requests', {
          retryAfterSeconds: take.retryAfterSeconds,
        });
      }
      const account = await findStaffByEmail(db, email);
      // The directory of the service decides whether a code goes out (else a decoy state).
      const outcome = await otp.requestOtp({
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: email,
        ip,
      });
      let result: ResetRequestResult;
      if (account === undefined) result = 'no_account';
      else if (!canResetStaffPassword(account)) result = 'not_allowed';
      else result = outcome.status === 'limited' ? 'limited' : 'sent';
      const accountId = account?.id ?? null;
      await withAudit(
        db,
        anonymousAuditContextOf(req, {
          action: 'staff.password_reset_requested',
          objectType: STAFF_OBJECT_TYPE,
          objectId: accountId,
          newValue: { result },
        }),
        () => Promise.resolve(),
      );
      this.logger.info(
        { event: 'staff_password_reset_requested', result, accountId, requestId },
        'staff password reset requested',
      );
      return {
        status: 'accepted',
        expiresInSeconds: otpConfig.otpTtlSeconds,
        resendAfterSeconds: otpConfig.resendCooldownSeconds,
      };
    });
  }

  // The verify of a code. A take that the verify limit refuses gives 429 with Retry-After for each
  // e-mail, and no code is checked. A wrong, ended or used code, and a code that an OTP limit of
  // R1-05 refuses, give 422 otp_invalid. A right code clears the count of the pair of the e-mail and
  // the IP address. The verify writes no audit row and reads no account. Throws
  // BadRequestException (400) and CodedHttpException (422 otp_invalid, 429 too_many_requests).
  verifyOtp(emailText: string, code: string, req: Request): Promise<ResetVerified> {
    const email = emailOf(emailText);
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { config, resetVerifyLimit, otp } = this.runtime;
      const ip = clientIpOf(req);
      const subject = resetSubject(config.sessionHmacKey, email);
      const take = await resetVerifyLimit.take(subject, ip);
      if (!take.allowed) {
        throw new CodedHttpException(429, 'too_many_requests', {
          retryAfterSeconds: take.retryAfterSeconds,
        });
      }
      const result = await otp.verifyOtp({
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: email,
        code,
        ip,
      });
      if (!('verified' in result) || !result.verified) {
        throw new CodedHttpException(422, 'otp_invalid');
      }
      await resetVerifyLimit.succeed(subject, ip);
      return { verified: true, verificationToken: result.verificationToken };
    });
  }

  // The complete. The order: the length rules of the password; the token, without its use; the
  // account (it can still reset); the rules with the data of the account and password_same; the end
  // of the sessions and the trusts; 1 transaction with the write, the audit row and the use of the
  // token. Thus a wrong token never shows the data of an account, and a password that a rule
  // refuses, or a failed step before the commit, keeps the token. Throws BadRequestException (400) and
  // CodedHttpException (422 password_too_short | password_too_long | password_personal_data |
  // password_same | verification_invalid), and 500 after a committed change when a step after the
  // change fails.
  complete(input: CompleteInput, req: Request): Promise<void> {
    const email = emailOf(input.email);
    const password = input.newPassword.normalize('NFC');
    applyStaffPasswordRules(password, { email: '', name: '' });
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { db, hasher, now, otp } = this.runtime;
      const target = {
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: email,
        token: input.verificationToken,
      } as const;
      if (!(await otp.checkVerification(target))) throw verificationInvalid();
      // The account can still reset now (a disable, a role change or a 2FA reset after the verify).
      const account = await findStaffByEmail(db, email);
      if (!canResetStaffPassword(account)) throw verificationInvalid();
      applyStaffPasswordRules(password, account);
      if (await hasher.verify(account.passwordHash, password)) {
        throw new CodedHttpException(422, 'password_same');
      }
      // The contexts are made before the consume: a bad req.ip (400) uses up no token.
      const context = anonymousAuditContextOf(req, {
        action: 'staff.password_reset',
        objectType: STAFF_OBJECT_TYPE,
        objectId: account.id,
      });
      const unlockContext = anonymousAuditContextOf(req, {
        action: 'staff.login_unlock',
        objectType: STAFF_OBJECT_TYPE,
        objectId: account.id,
        newValue: { by: 'password_reset' },
      });
      const passwordHash = await hasher.hash(password);
      // Before the write: a failure here gives 500 with no change, and the token stays.
      await this.endAccess(account, requestId);
      try {
        await withAuditContext(db, context, async (trx) => {
          const changed = await updateStaffPassword(trx, {
            id: account.id,
            passwordHash,
            expectedHash: account.passwordHash,
            mustChange: false,
            now: now(),
          });
          if (!changed) throw new ResetRefused();
          await addAuditEvent(trx, context);
          // The last step before the commit: a failed write or audit row keeps the token.
          if (!(await otp.consumeVerification(target))) throw new ResetRefused();
        });
      } catch (error) {
        if (error instanceof ResetRefused) throw verificationInvalid();
        throw error;
      }
      await this.afterReset(account, email, requestId, unlockContext);
    });
  }

  // The end of all sessions, then of all trusts (R1-70) of the account. The reset sets no trust
  // cookie. Throws the error of a failed step.
  private async endAccess(account: StaffAccount, requestId: string | null): Promise<void> {
    const { sessions, loginTrust } = this.runtime;
    await sessions.endAll(account.id);
    await loginTrust.revokeAll(account.id);
    this.logger.info(
      {
        event: 'staff_login_trust_revoked',
        accountId: account.id,
        by: 'password_reset',
        requestId,
      },
      'staff login trust revoked',
    );
  }

  // The steps after the commit: the end of all sessions and of all trusts again (up to
  // AFTER_COMMIT_TRIES tries each), the clear of the login limit and of the second-factor lock of
  // the account (R1-46, owner answer Q6) and of the 2 reset limit sets of the e-mail, the notice
  // and the log line. Each step runs, also when an earlier step fails. A failure gives 1 log line
  // staff_password_reset_failed with changeCommitted true (the error of the first failed step) and
  // InternalServerErrorException (500).
  private async afterReset(
    account: StaffAccount,
    email: string,
    requestId: string | null,
    unlockContext: AuditContext,
  ): Promise<void> {
    const {
      config,
      db,
      sessions,
      loginLimit,
      loginTrust,
      secondFactorTries,
      resetRequestLimit,
      resetVerifyLimit,
    } = this.runtime;
    const failures: unknown[] = [];
    const step = async (work: () => Promise<void>): Promise<void> => {
      try {
        await work();
      } catch (error) {
        failures.push(error);
      }
    };
    const retried = async (work: () => Promise<void>): Promise<void> => {
      for (let tries = 1; ; tries += 1) {
        try {
          await work();
          return;
        } catch (error) {
          if (tries >= AFTER_COMMIT_TRIES) throw error;
        }
      }
    };
    // A login between the first end and the commit has a session or a trust of the old password.
    await step(() => retried(() => sessions.endAll(account.id)));
    await step(() => retried(() => loginTrust.revokeAll(account.id)));
    // The clear of the login limit and of the second-factor lock: 1 audit row when a delay or a lock
    // of the login is active, or the second factor has a lock or a count, then the clear of each
    // counter of the account (the epoch) and of the second-factor tries.
    await step(async () => {
      const subject = staffAccountSubject(account.id);
      const second = await secondFactorTries.state(subject);
      if (
        (await loginLimit.lockActive(subject)) ||
        second.lockedSeconds > 0 ||
        second.failures > 0
      ) {
        await withAudit(db, unlockContext, () => Promise.resolve());
      }
      await loginLimit.unlockAll(subject);
      await secondFactorTries.clear(subject);
    });
    await step(async () => {
      const subject = resetSubject(config.sessionHmacKey, email);
      await resetRequestLimit.unlockAll(subject);
      await resetVerifyLimit.unlockAll(subject);
    });
    // sendNotices never throws: an error of the queue gives its own log line.
    await sendNotices(
      this.runtime,
      this.logger,
      [
        {
          templateCode: 'account_security_notice_email',
          channel: 'email',
          recipient: account.email,
          variables: {},
          purpose: 'account_security_notice',
        },
      ],
      requestId,
    );
    this.logger.info(
      { event: 'staff_password_reset_completed', accountId: account.id, requestId },
      'staff password reset completed',
    );
    if (failures.length > 0) {
      this.logger.error(
        {
          event: 'staff_password_reset_failed',
          ...errorFields(failures[0]),
          changeCommitted: true,
          requestId,
        },
        'staff password reset failed',
      );
      throw new InternalServerErrorException();
    }
  }

  // Runs work. An HttpException goes to the caller. Any other error (Redis, the queue, PostgreSQL)
  // gives 1 log line staff_password_reset_failed (the name and the code of the error) and
  // InternalServerErrorException (500): its message never goes to the error filter.
  async guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'staff_password_reset_failed', ...errorFields(error), requestId },
        'staff password reset failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
