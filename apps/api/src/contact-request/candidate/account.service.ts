// The read and the refuse of the open contact change request of the account of the session (R1-105).
// The answer has no contact value and no name of a staff member. The refuse writes 1 audit event with
// the candidate as the actor. The state function locks the row of the request, so of a refuse and a
// completion at the same time, 1 wins. The log lines have only IDs, the event name and the name and
// the code of an error.
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { holdAccountAccess, sessionEnded } from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import {
  CONTACT_REQUEST_OBJECT_TYPE,
  ContactRequestError,
  endRequest,
  findWaitingOf,
  isOpen,
  type ContactRequest,
  type Lost,
} from '@prb/contact-requests';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../../account/account.runtime.js';
import { sessionAccountOf } from '../../account/request.js';
import { ACCOUNT_RUNTIME } from '../../account/tokens.js';
import { auditContextOf } from '../../audit/request-audit.js';

// Each time is ISO 8601. completableFrom is null until the warnings are in the queue.
export type OwnRequest =
  | { open: false }
  | {
      open: true;
      lost: Lost;
      createdAt: string;
      completableFrom: string | null;
      expiresAt: string;
    };

@Injectable()
export class ContactRequestAccountService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // Throws UnauthorizedException (401) for a session of an account that is not there.
  read(req: Request): Promise<OwnRequest> {
    return this.guarded(req, async () => {
      const { account } = await sessionAccountOf(this.runtime, req);
      const request = await this.openOf(account.id);
      if (request === undefined) return { open: false };
      return {
        open: true,
        lost: request.lost,
        createdAt: request.requestedAt.toISOString(),
        completableFrom: request.completableFrom?.toISOString() ?? null,
        expiresAt: request.expiresAt.toISOString(),
      };
    });
  }

  // Throws CodedHttpException (409 request_not_open): no open request, or another step ended it
  // first.
  refuse(req: Request): Promise<void> {
    return this.guarded(req, async () => {
      const { db, now } = this.runtime;
      const { account, record } = await sessionAccountOf(this.runtime, req);
      const request = await this.openOf(account.id);
      if (request === undefined) throw new CodedHttpException(409, 'request_not_open');
      const { id } = request;
      const context = auditContextOf(req, {
        action: 'contact_request.refuse',
        objectType: CONTACT_REQUEST_OBJECT_TYPE,
        objectId: id,
      });
      try {
        await withAudit(db, context, async (trx) => {
          // R1-116: no refuse commits after a staff lock of the account.
          const access = await holdAccountAccess(trx, account.id);
          if (access === undefined || sessionEnded(access, record.createdAt)) {
            throw new UnauthorizedException();
          }
          await endRequest(trx, { id, state: 'refused', now: now() });
        });
      } catch (error) {
        if (error instanceof ContactRequestError && error.code === 'not_open') {
          throw new CodedHttpException(409, 'request_not_open');
        }
        throw error;
      }
      this.logger.warn(
        {
          event: 'contact_request_refused',
          contactRequestId: id,
          accountId: account.id,
          staffId: request.requestedBy,
          requestId: requestIdOf(req),
        },
        'contact request refused',
      );
    });
  }

  private async openOf(accountId: string): Promise<ContactRequest | undefined> {
    const request = await findWaitingOf(this.runtime.db, accountId);
    return request !== undefined && isOpen(request, this.runtime.now()) ? request : undefined;
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row)
  // and 500.
  private async guarded<T>(req: Request, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'contact_request_account_error',
          ...errorFields(error),
          requestId: requestIdOf(req),
        },
        'contact request account error',
      );
      throw new InternalServerErrorException();
    }
  }
}
