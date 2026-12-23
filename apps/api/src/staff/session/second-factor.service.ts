// The renew of the second factor of the session of the request (R1-105). The code has the rules of
// login step 2: the steps s-1 to s+1, each code 1 time, and the same count of wrong codes and the
// same lock of the account (R1-46). A renew never ends the session. The log lines and the audit
// events have the account ID, never the code or the token.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import { STAFF_OBJECT_TYPE, type StaffAccount } from '@prb/staff';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { auditContextOf } from '../../audit/request-audit.js';
import { staffOf } from '../request.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import { staffAccountSubject } from './attempts.store.js';
import { StaffLoginService } from './staff-login.service.js';

@Injectable()
export class StaffSecondFactorService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(StaffLoginService) private readonly logins: StaffLoginService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // Throws CodedHttpException (401 second_factor_invalid, 409 enrolment_required, 429
  // too_many_requests with Retry-After) and InternalServerErrorException (500).
  async renew(req: Request, code: string): Promise<void> {
    const { account, session } = staffOf(req);
    try {
      await this.check(req, account, code);
      // The audit event commits before the mark: no mark is without an event.
      await this.record(req, account, 'staff.second_factor_renewed');
      await this.runtime.recentFactor.mark(session.token);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'staff_second_factor_renew_error',
          ...errorFields(error),
          accountId: account.id,
          requestId: requestIdOf(req),
        },
        'staff second factor renew error',
      );
      throw new InternalServerErrorException();
    }
  }

  private async check(req: Request, account: StaffAccount, code: string): Promise<void> {
    const { secondFactorTries } = this.runtime;
    if (account.totpEnabledAt === null || account.totpSecretEnc === null) {
      throw new CodedHttpException(409, 'enrolment_required');
    }
    const subject = staffAccountSubject(account.id);
    const take = await secondFactorTries.take(subject);
    if (!take.allowed) {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: take.retryAfterSeconds,
      });
    }
    if (!(await this.logins.verifyTotp(account.id, account.totpSecretEnc, code))) {
      return this.refuse(req, account, subject);
    }
    await secondFactorTries.succeed(subject);
  }

  // A wrong code: the count, 1 log line and 1 audit event staff.second_factor_failed. With a new
  // lock also 1 log line and 1 audit event staff.login_locked, as in login step 2.
  private async refuse(req: Request, account: StaffAccount, subject: string): Promise<never> {
    const { locked } = await this.runtime.secondFactorTries.fail(subject);
    this.runtime.loginMetrics.failure('second_factor');
    const fields = { accountId: account.id, ip: clientIpOf(req), requestId: requestIdOf(req) };
    this.logger.info(
      { event: 'staff_second_factor_failed', ...fields },
      'staff second factor failed',
    );
    await this.record(req, account, 'staff.second_factor_failed');
    if (locked) {
      this.logger.warn(
        { event: 'staff_second_factor_locked', ...fields },
        'staff second factor locked',
      );
      await this.record(req, account, 'staff.login_locked', { factor: 'second_factor' });
    }
    throw new CodedHttpException(401, 'second_factor_invalid');
  }

  private async record(
    req: Request,
    account: StaffAccount,
    action: string,
    newValue?: Record<string, unknown>,
  ): Promise<void> {
    const context = auditContextOf(req, {
      action,
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
      ...(newValue === undefined ? {} : { newValue }),
    });
    await withAudit(this.runtime.db, context, () => Promise.resolve());
  }
}
