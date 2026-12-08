// The password change of a candidate with a session (design 16, owner answer Q9). A wrong current
// password uses the counter of the login lock (the subject of the account). The write changes the
// hash only when the stored hash is still the hash that the check verified, in withAudit (the audit
// trigger writes the marker, never the hash). After the commit the other sessions end, the current
// session gets a new token, and the security notice goes to the mobile number. The log lines have
// the account ID, the IP address and the request ID only: never a password, a hash or a token.
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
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
import type { AccountRuntime } from '../account.runtime.js';
import { sendNotices } from '../notices.js';
import { applyPasswordRules } from '../password-rules.js';
import { sessionOf } from '../request.js';
import { accountSubject } from '../session/login-attempts.store.js';
import type { SessionRecord } from '../session/session.store.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';

export interface ChangeInput {
  currentPassword: string;
  newPassword: string;
}

// The stored hash changed between the check and the write (a newer password won): no row changed.
// The error rolls back the audit row too.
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

  // Returns the new session token. Throws CodedHttpException: 429 too_many_requests, 422
  // current_password_wrong, 422 password_too_short | password_too_long | password_personal_data.
  change(input: ChangeInput, req: Request): Promise<{ token: string }> {
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { db, hasher, attempts, sessions, now } = this.runtime;
      // The IP address is read first: a bad req.ip (400) stops the change before the commit.
      const ip = clientIpOf(req);
      const { token, record } = sessionOf(req);
      const account = await findAccountById(db, record.accountId);
      if (account === undefined) {
        // The session of an account that is not there ends.
        await sessions.end(token);
        throw new UnauthorizedException();
      }
      const subject = accountSubject(account.id);
      // The try is taken before the hash: a locked account runs no hash.
      const take = await attempts.take(subject);
      if (!take.allowed) {
        throw new CodedHttpException(429, 'too_many_requests', {
          retryAfterSeconds: take.retryAfterSeconds,
        });
      }
      const verified = await hasher.verify(
        account.passwordHash,
        input.currentPassword.normalize('NFC'),
      );
      if (!verified) {
        await attempts.fail(subject);
        throw currentPasswordWrong();
      }
      await attempts.succeed(subject);

      const password = applyPasswordRules(() => {
        const normal = normalizePassword(input.newPassword);
        checkPasswordRules(normal, account);
        return normal;
      });
      const passwordHash = await hasher.hash(password);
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
            expected: { passwordHash: account.passwordHash },
            setChangedAt: true,
          });
          if (!changed) throw new ChangeRefused();
        });
      } catch (error) {
        // The given current password is no longer the stored one. No try is counted.
        if (error instanceof ChangeRefused) throw currentPasswordWrong();
        throw error;
      }
      return this.afterChange(account, record, ip, requestId);
    });
  }

  // The steps after the commit (owner answer Q9): the other sessions end and the current session
  // gets a new token, the notice, the log line. Each step runs, also when an earlier step fails.
  // When the rotation fails, all sessions of the account end. A failure gives 1 log line
  // password_change_failed with changeCommitted true (the error of the first failed step) and
  // InternalServerErrorException (500), with no new token. The field is not passwordChanged: the
  // logger hides each key that contains "password".
  private async afterChange(
    account: CandidateAccount,
    record: SessionRecord,
    ip: string,
    requestId: string | null,
  ): Promise<{ token: string }> {
    const { sessions } = this.runtime;
    const failures: unknown[] = [];
    let token: string | undefined;
    try {
      ({ token } = await sessions.rotate(record));
    } catch (error) {
      failures.push(error);
      try {
        await sessions.endAll(account.id);
      } catch (endError) {
        failures.push(endError);
      }
    }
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
      { event: 'password_changed', accountId: account.id, ip, requestId },
      'password changed',
    );
    if (token === undefined) {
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
    return { token };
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
