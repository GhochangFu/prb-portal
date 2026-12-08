// The password reset with an OTP (design 16, owner answers Q5, Q9 and Q12): the OTP goes only to
// the mobile number of the account. The answers do not show whether an account exists (Review
// Focus 5): a mobile login with no account gets the decoy of the OTP service, and a registration
// number with no account gets a decoy mobile number and the decoy service. The complete changes the
// hash 1 time for 1 token, in withAudit, then ends all sessions, removes the login lock and adds
// the security notice. The log lines have the account ID, the IP address and the request ID only:
// never the mobile number, a password, a hash, a code or a token.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  ACCOUNT_OBJECT_TYPE,
  AccountRuleError,
  checkPasswordRules,
  findAccountByLogin,
  normalizePassword,
  parseLogin,
  updatePasswordHash,
  type CandidateAccount,
  type LoginId,
} from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import type { OtpService } from '@prb/notify';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { anonymousAuditContextOf } from '../../audit/request-audit.js';
import type { AccountRuntime } from '../account.runtime.js';
import { sendNotices } from '../notices.js';
import { accountSubject } from '../session/login-attempts.store.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import { decoyMobile } from './decoy.js';

// The values of resolve: the mobile number of the OTP calls, the account (when one exists) and the
// OTP service for the number.
export interface ResetTarget {
  mobile: string;
  account: CandidateAccount | undefined;
  service: OtpService;
}

export interface CompleteInput {
  login: LoginId;
  verificationToken: string;
  newPassword: string;
}

// The results of the OTP service (TC-R1-05-76 allows apps/api to name only a fixed list of
// exports of @prb/notify).
type OtpRequestResult = Awaited<ReturnType<OtpService['requestOtp']>>;
type OtpVerifyResult = Awaited<ReturnType<OtpService['verifyOtp']>>;

const PURPOSE = 'password_reset';
const CHANNEL = 'sms';

// The stored row changed between the read and the write (another change of the mobile number): no
// row changed. The error rolls back the audit row too.
class ResetRefused extends Error {
  override readonly name = 'ResetRefused';
}

// The login text, or 400 when it is not a mobile number or a registration number.
export function resetLoginOf(value: string): LoginId {
  try {
    return parseLogin(value);
  } catch (error) {
    if (error instanceof AccountRuleError) throw new BadRequestException();
    throw error;
  }
}

// The NFC form of the new password. Throws CodedHttpException (422) with the code of the rule:
// password_too_short or password_too_long.
export function resetPasswordOf(value: string): string {
  try {
    return normalizePassword(value);
  } catch (error) {
    if (
      error instanceof AccountRuleError &&
      (error.code === 'password_too_short' || error.code === 'password_too_long')
    ) {
      throw new CodedHttpException(422, error.code);
    }
    throw error;
  }
}

// The personal-data rule with the data of the account. Throws CodedHttpException (422
// password_personal_data).
function checkPersonalData(password: string, account: CandidateAccount): void {
  try {
    checkPasswordRules(password, account);
  } catch (error) {
    if (error instanceof AccountRuleError && error.code === 'password_personal_data') {
      throw new CodedHttpException(422, error.code);
    }
    throw error;
  }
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

  // The OTP request, after the bot check.
  requestOtp(login: LoginId, req: Request): Promise<OtpRequestResult> {
    return this.guarded(requestIdOf(req), async () => {
      const { mobile, service } = await this.resolve(login);
      return service.requestOtp({
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: mobile,
        ip: clientIpOf(req),
      });
    });
  }

  verifyOtp(login: LoginId, code: string, req: Request): Promise<OtpVerifyResult> {
    return this.guarded(requestIdOf(req), async () => {
      const { mobile, service } = await this.resolve(login);
      return service.verifyOtp({
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: mobile,
        code,
        ip: clientIpOf(req),
      });
    });
  }

  // The complete. The password rules run before the token is consumed. Throws CodedHttpException:
  // 422 password_too_short | password_too_long | password_personal_data, 422 verification_invalid.
  complete(input: CompleteInput, req: Request): Promise<void> {
    const requestId = requestIdOf(req);
    const password = resetPasswordOf(input.newPassword);
    return this.guarded(requestId, async () => {
      const { hasher, db, sessions, attempts, now } = this.runtime;
      const { mobile, account, service } = await this.resolve(input.login);
      if (account !== undefined) checkPersonalData(password, account);
      // The context is made before the consume: a bad req.ip (400) uses up no token.
      const context = anonymousAuditContextOf(req, {
        action: 'account.password_reset',
        objectType: ACCOUNT_OBJECT_TYPE,
        objectId: account?.id ?? null,
      });
      const consumed = await service.consumeVerification({
        purpose: PURPOSE,
        channel: CHANNEL,
        recipient: mobile,
        token: input.verificationToken,
      });
      if (!consumed || account === undefined) {
        throw new CodedHttpException(422, 'verification_invalid');
      }

      const passwordHash = await hasher.hash(password);
      try {
        await withAudit(db, context, async (trx) => {
          const changed = await updatePasswordHash(trx, {
            id: account.id,
            passwordHash,
            now: now(),
            expected: { mobile: account.mobile },
            setChangedAt: true,
          });
          if (!changed) throw new ResetRefused();
        });
      } catch (error) {
        if (error instanceof ResetRefused) {
          throw new CodedHttpException(422, 'verification_invalid');
        }
        throw error;
      }

      // Owner answer Q9: a reset ends all sessions and removes the lock.
      await sessions.endAll(account.id);
      await attempts.clear(accountSubject(account.id));
      await sendNotices(
        this.runtime,
        this.logger,
        [
          {
            templateCode: 'account_security_notice_sms',
            channel: 'sms',
            recipient: account.mobile,
            variables: {},
            purpose: 'account_security_notice',
          },
        ],
        requestId,
      );
      this.logger.info(
        {
          event: 'password_reset_completed',
          accountId: account.id,
          ip: clientIpOf(req),
          requestId,
        },
        'password reset completed',
      );
    });
  }

  // Runs work. An error of Redis, of the store or of the gate gives 1 log line
  // password_reset_failed (the name and the code of the error) and InternalServerErrorException
  // (500): its message never goes to the error filter. This is the only place of the log line
  // password_reset_failed.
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
