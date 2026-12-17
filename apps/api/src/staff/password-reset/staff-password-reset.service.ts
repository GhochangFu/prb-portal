// The staff password reset with an OTP to the staff e-mail (R1-45, design 16). The answers do not
// show whether an e-mail has an account that can reset (Review Focus 5): each allowed request does
// the same work (1 take of the limit, 1 read of the account, 1 OTP state, 1 audit row) and gives the
// same body ACC. The OTP service sends a code only to an account that the staff recipient directory
// accepts (active, not vle_operator, an active 2FA); for each other e-mail it makes a decoy state.
// The log lines and the audit rows have the account ID and the request ID only: never the e-mail,
// a code, a token, a password or a hash.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import { STAFF_OBJECT_TYPE, findStaffByEmail } from '@prb/staff';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { anonymousAuditContextOf } from '../../audit/request-audit.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import { resetEmail, resetSubject } from './reset-subject.js';
import { canResetStaffPassword } from './staff-directory.js';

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

const PURPOSE = 'staff_password_reset';
const CHANNEL = 'email';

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
