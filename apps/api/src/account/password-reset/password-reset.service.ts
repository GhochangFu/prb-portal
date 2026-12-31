// The password reset with an OTP (design 16, owner answers Q5, Q9, Q12 and Q17): the OTP goes only
// to the mobile number of the account. The answers do not show whether an account exists (Review
// Focus 5): a mobile login with no account gets the decoy of the OTP service, a registration number
// with no account gets a decoy mobile number and the decoy service, and a limit of R1-05 gives the
// same answer as a request or a verify under the limit (owner answer Q17). The person also gives the
// date of birth of the account (R1-159, owner decision of 2026-12-31): a mobile number can go to
// another person. The verify compares it after a right code, and the complete compares it again,
// because the OTP service (apps/otp) also gives a token of this purpose. The complete checks the
// token before the rules with the data of the account, changes the hash 1 time for 1 token in
// withAudit, then ends all sessions and all trusted devices (R1-70), clears the login limit of the
// account and of its 2 login texts (R1-46, R1-72: 1 audit row account.login_unlock when a delay or
// a lock of one of them was active) and adds the password notices (R1-110, R1-122). The log lines have the
// account ID, the IP address and the request ID only: never the mobile number, a password, a hash,
// a code or a token.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import {
  ACCOUNT_OBJECT_TYPE,
  checkPasswordRules,
  findAccountByLogin,
  normalizePassword,
  passwordEnded,
  updatePasswordHash,
  type CandidateAccount,
  type LoginId,
} from '@prb/accounts';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import type { OtpService } from '@prb/notify';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { anonymousAuditContextOf } from '../../audit/request-audit.js';
import type { AccountRuntime } from '../account.runtime.js';
import { passwordChangedNotices, sendNotices } from '../notices.js';
import { applyPasswordRules } from '../password-rules.js';
import { accountSubjects } from '../session/login-attempts.store.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import { decoyMobile } from './decoy.js';

// The values of resolve: the mobile number of the OTP calls, the account (when one exists) and the
// OTP service for the number.
export interface ResetTarget {
  mobile: string;
  account: CandidateAccount | undefined;
  service: OtpService;
}

export interface VerifyInput {
  login: LoginId;
  dateOfBirth: string; // YYYY-MM-DD
  code: string;
}

export interface CompleteInput {
  login: LoginId;
  dateOfBirth: string; // YYYY-MM-DD
  verificationToken: string;
  newPassword: string;
}

// The answer of each OTP request of the reset (the body ACC).
export interface ResetOtpAccepted {
  status: 'accepted';
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface ResetVerified {
  verified: true;
  verificationToken: string;
}

const PURPOSE = 'password_reset';
const CHANNEL = 'sms';

// The stored row changed between the read and the write (another change of the mobile number): no
// row changed. The error rolls back the audit row too.
class ResetRefused extends Error {
  override readonly name = 'ResetRefused';
}

function verificationInvalid(): CodedHttpException {
  return new CodedHttpException(422, 'verification_invalid');
}

@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The mobile number that the OTP calls use for a login text, and the service for it.
  async resolve(login: LoginId): Promise<ResetTarget> {
    const { db, otp, otpDecoy, config } = this.runtime;
    const account = await findAccountByLogin(db, login);
    if (account !== undefined) return { mobile: account.mobile, account, service: otp };
    // The OTP service makes the decoy of a mobile number with no account.
    if (login.kind === 'mobile') return { mobile: login.mobile, account: undefined, service: otp };
    return {
      mobile: decoyMobile(config.sessionHmacKey, login.registrationNo),
      account: undefined,
      service: otpDecoy,
    };
  }

  // The OTP request, after the bot check. A limited request gives the same answer as an accepted
  // request (owner answer Q17): the R1-05 limit still applies, so no message goes out.
  requestOtp(login: LoginId, req: Request): Promise<ResetOtpAccepted> {
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { mobile, service } = await this.resolve(login);
      const ip = clientIpOf(req);
      const result = await service.requestOtp({
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: mobile,
        ip,
      });
      if (result.status === 'limited') this.logLimited(ip, requestId, 'otp');
      // The values of an accepted result of the OTP service.
      const { otpTtlSeconds, resendCooldownSeconds } = this.runtime.config.otp;
      return {
        status: 'accepted',
        expiresInSeconds: otpTtlSeconds,
        resendAfterSeconds: resendCooldownSeconds,
      };
    });
  }

  // The verify. A limited verify gives the same 422 otp_invalid as a wrong code (owner answer
  // Q17). A right code with no account or with another date of birth gives no token (R1-159): the
  // code is used up, so 1 code permits 1 date. Throws CodedHttpException (422 otp_invalid, 422
  // verification_invalid).
  verifyOtp(input: VerifyInput, req: Request): Promise<ResetVerified> {
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { mobile, account, service } = await this.resolve(input.login);
      const ip = clientIpOf(req);
      const result = await service.verifyOtp({
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: mobile,
        code: input.code,
        ip,
      });
      if ('status' in result) this.logLimited(ip, requestId, 'verify');
      if (!('verified' in result) || !result.verified) {
        throw new CodedHttpException(422, 'otp_invalid');
      }
      if (account === undefined) throw verificationInvalid();
      if (account.dateOfBirth !== input.dateOfBirth) {
        this.logRefused(account.id, ip, requestId, 'verify');
        throw verificationInvalid();
      }
      return { verified: true, verificationToken: result.verificationToken };
    });
  }

  // The R1-05 limit refused a reset step: a server log line only, with no recipient and no login
  // text. The answer is the same as for an accepted request or a wrong code (owner answer Q17).
  private logLimited(ip: string, requestId: string | null, step: 'otp' | 'verify'): void {
    this.logger.info({ event: 'password_reset_limited', ip, requestId, step }, 'reset limited');
  }

  // A person with the right code gave another date of birth (R1-159): a server log line with no date.
  private logRefused(
    accountId: string,
    ip: string,
    requestId: string | null,
    step: 'verify' | 'complete',
  ): void {
    this.logger.info(
      { event: 'password_reset_refused', reason: 'date_of_birth', accountId, ip, requestId, step },
      'password reset refused',
    );
  }

  // The complete. The order: the length of the password; the token, without its use; the date of
  // birth (a wrong date uses up the token, so 1 token permits 1 date, R1-159); the rules
  // with the data of the account; the use of the token; the write. Thus a wrong token never shows
  // the data of an account (TC-R1-06-104), and a password that a rule refuses keeps the token.
  // Throws CodedHttpException: 422 password_too_short | password_too_long |
  // password_personal_data, 422 password_same (only after a staff lock), 422 verification_invalid
  // (also for an account with a staff lock).
  complete(input: CompleteInput, req: Request): Promise<void> {
    const requestId = requestIdOf(req);
    const password = applyPasswordRules(() => normalizePassword(input.newPassword));
    return this.guarded(requestId, async () => {
      const { hasher, db, now } = this.runtime;
      const { mobile, account, service } = await this.resolve(input.login);
      const target = {
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: mobile,
        token: input.verificationToken,
      } as const;
      if (!(await service.checkVerification(target)) || account === undefined) {
        throw verificationInvalid();
      }
      if (account.dateOfBirth !== input.dateOfBirth) {
        await service.consumeVerification(target);
        this.logRefused(account.id, clientIpOf(req), requestId, 'complete');
        throw verificationInvalid();
      }
      applyPasswordRules(() => {
        checkPasswordRules(password, account);
      });
      // R1-116: after a staff lock and its unlock the old password must not come back. Only a person
      // with a right token sees this answer, and the token stays valid for another password.
      if (
        !account.access.locked &&
        passwordEnded(account) &&
        (await hasher.verify(account.passwordHash, password))
      ) {
        throw new CodedHttpException(422, 'password_same');
      }
      // The context is made before the consume: a bad req.ip (400) uses up no token.
      const context = anonymousAuditContextOf(req, {
        action: 'account.password_reset',
        objectType: ACCOUNT_OBJECT_TYPE,
        objectId: account.id,
      });
      // The context of the unlock row (R1-46) is made before the consume too.
      const unlockContext = anonymousAuditContextOf(req, {
        action: 'account.login_unlock',
        objectType: ACCOUNT_OBJECT_TYPE,
        objectId: account.id,
        newValue: { by: 'password_reset' },
      });
      if (!(await service.consumeVerification(target))) throw verificationInvalid();

      const passwordHash = await hasher.hash(password);
      try {
        await withAudit(db, context, async (trx) => {
          const changed = await updatePasswordHash(trx, {
            id: account.id,
            passwordHash,
            now: now(),
            expected: { mobile: account.mobile, accessEndedAt: account.access.endedAt },
            setChangedAt: true,
          });
          // A lock or an unlock after the read of the account refuses the reset: the check of the
          // old password is not true any more. An unlock with a late clock keeps the end of the
          // access, so an account that was locked at the read is refused in each case.
          if (!changed || account.access.locked) throw new ResetRefused();
        });
      } catch (error) {
        if (error instanceof ResetRefused) throw verificationInvalid();
        throw error;
      }
      await this.afterReset(account, clientIpOf(req), requestId, unlockContext);
    });
  }

  // The steps after the commit (owner answer Q9): the end of all sessions and of all trusts (R1-70),
  // the clear of the limit, the notice and the log line. Each step runs, also when an earlier step
  // fails. A failure gives 1 log line password_reset_failed with changeCommitted true (the error of
  // the first failed step) and InternalServerErrorException (500). The field is not passwordChanged: the logger hides each
  // key that contains "password".
  private async afterReset(
    account: CandidateAccount,
    ip: string,
    requestId: string | null,
    unlockContext: AuditContext,
  ): Promise<void> {
    const { sessions, loginLimit, loginTrust, db } = this.runtime;
    const failures: unknown[] = [];
    const step = async (work: () => Promise<void>): Promise<void> => {
      try {
        await work();
      } catch (error) {
        failures.push(error);
      }
    };
    await step(() => sessions.endAll(account.id));
    // All trusted devices of the account end (R1-70), after the sessions (planner decision P5).
    // The reset sets no trust cookie.
    await step(async () => {
      await loginTrust.revokeAll(account.id);
      this.logger.info(
        { event: 'login_trust_revoked', accountId: account.id, by: 'password_reset', requestId },
        'login trust revoked',
      );
    });
    // The clear of the login limit (R1-72): the account subject and the 2 login text subjects (the
    // mobile number and the registration number). Each of the 3 subjects is read: 1 audit row when
    // a delay or a lock of one of them is active. Then the clear of each counter of the 3 subjects
    // (the epoch).
    await step(async () => {
      const subjects = accountSubjects(account);
      let active = false;
      for (const subject of subjects) {
        if (await loginLimit.lockActive(subject)) active = true;
      }
      if (active) await withAudit(db, unlockContext, () => Promise.resolve());
      for (const subject of subjects) await loginLimit.unlockAll(subject);
    });
    // sendNotices never throws: an error of the queue gives its own log line.
    await sendNotices(this.runtime, this.logger, passwordChangedNotices(account), requestId);
    this.logger.info(
      { event: 'password_reset_completed', accountId: account.id, ip, requestId },
      'password reset completed',
    );
    if (failures.length > 0) {
      this.logger.error(
        {
          event: 'password_reset_failed',
          ...errorFields(failures[0]),
          changeCommitted: true,
          requestId,
        },
        'password reset failed',
      );
      throw new InternalServerErrorException();
    }
  }

  // Runs work. An error of Redis, of the store or of the gate gives 1 log line
  // password_reset_failed (the name and the code of the error) and InternalServerErrorException
  // (500): its message never goes to the error filter.
  async guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'password_reset_failed', ...errorFields(error), requestId },
        'password reset failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
