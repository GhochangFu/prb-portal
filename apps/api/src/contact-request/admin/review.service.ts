// The review of the contact change requests by a super admin (R1-105): the list of all requests, the
// read of 1 request and the cancel of an open request. Each read is 1 withAudit with no data change
// (design 14 point 1): 1 audit event with no contact value. Each contact value of an answer is
// masked, and only the read of 1 request has the proof reference and the reason. The state of an
// answer is the state at the time of the read: no job ends a request by time. A refused request
// writes no event. No log line has a contact value, the proof reference or a reason.
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { findAccountContacts } from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import {
  CONTACT_REQUEST_OBJECT_TYPE,
  ContactRequestError,
  endRequest,
  findRequest,
  listRequests,
  maskEmail,
  maskMobile,
  type ContactRequest,
} from '@prb/contact-requests';
import { CodedHttpException, LOGGER } from '@prb/http';
import { findStaffNames } from '@prb/staff';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { StaffRuntime } from '../../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../../staff/tokens.js';
import type { ContactCall } from './contact-call.js';
import type { DetailItem, ListAnswer, ListItem } from './contact-request.dto.js';
import { encodeListCursor, type ListPosition } from './list-cursor.js';
import { candidateRequestOf, staffNameOf } from './request-view.js';

export const CONTACT_LIST_LIMIT = 50;

function itemOf(
  request: ContactRequest,
  registrationNos: ReadonlyMap<string, string>,
  names: ReadonlyMap<string, string>,
  now: Date,
): ListItem {
  const registrationNo = registrationNos.get(request.accountId);
  if (registrationNo === undefined) throw new Error('contact_request_account_missing');
  return {
    ...candidateRequestOf(request, names, now),
    candidateId: request.accountId,
    registrationNo,
    bothLost: request.lost === 'both',
    oldMobile: maskMobile(request.oldMobile),
    oldEmail: maskEmail(request.oldEmail),
    newMobile: request.newMobile === null ? null : maskMobile(request.newMobile),
    newEmail: request.newEmail === null ? null : maskEmail(request.newEmail),
  };
}

// The registration numbers of the accounts of the requests, by the account ID.
async function registrationNosOf(
  trx: Transaction<unknown>,
  requests: readonly ContactRequest[],
): Promise<Map<string, string>> {
  const ids = [...new Set(requests.map((request) => request.accountId))];
  const accounts = await findAccountContacts(trx, { by: 'ids', ids });
  return new Map(accounts.map((account) => [account.id, account.registrationNo]));
}

@Injectable()
export class ContactReviewService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // 1 page of the requests, newest first. open: only the requests that are open now. 1 audit event
  // contact_request.list with the count of the answer and the filter. All reads are in 1 snapshot.
  list(call: ContactCall, filter: { open: boolean; after?: ListPosition }): Promise<ListAnswer> {
    const { open, after } = filter;
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({ action: 'contact_request.list', objectType: CONTACT_REQUEST_OBJECT_TYPE }),
        async (trx): Promise<ListAnswer> => {
          const now = this.runtime.now();
          // 1 row more than a page shows that there is a next page.
          const rows = await listRequests(trx, {
            ...(open ? { open } : {}),
            ...(after === undefined ? {} : { after }),
            now,
            limit: CONTACT_LIST_LIMIT + 1,
          });
          const page = rows.slice(0, CONTACT_LIST_LIMIT);
          const registrationNos = await registrationNosOf(trx, page);
          const names = await findStaffNames(
            trx,
            page.map((request) => request.requestedBy),
          );
          const last = page.at(-1);
          return {
            items: page.map((request) => itemOf(request, registrationNos, names, now)),
            nextCursor:
              rows.length > page.length && last !== undefined ? encodeListCursor(last, open) : null,
          };
        },
        {
          isolationLevel: 'repeatable read',
          newValue: (answer) => ({ count: answer.items.length, open }),
        },
      ),
    );
  }

  // `id` in lower case. No request: 404 request_not_found, no event. 1 audit event
  // contact_request.read.
  read(call: ContactCall, id: string): Promise<DetailItem> {
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'contact_request.read',
          objectType: CONTACT_REQUEST_OBJECT_TYPE,
          objectId: id,
        }),
        async (trx): Promise<DetailItem> => {
          const request = await this.requestOf(trx, id);
          const { requestedBy, endedBy } = request;
          const names = await findStaffNames(
            trx,
            endedBy === null ? [requestedBy] : [requestedBy, endedBy],
          );
          const registrationNos = await registrationNosOf(trx, [request]);
          return {
            ...itemOf(request, registrationNos, names, this.runtime.now()),
            proofKind: request.proofKind,
            proofReference: request.proofReference,
            reason: request.reason,
            endText: request.endText,
            endedByName: endedBy === null ? null : staffNameOf(names, endedBy),
          };
        },
        { isolationLevel: 'repeatable read' },
      ),
    );
  }

  // Ends an open request. `id` in lower case. The recent second factor comes first, before any read:
  // 403 second_factor_required. The state function locks the row: of a cancel and
  // another end at the same time, 1 wins. No request: 404 request_not_found. A request that is not
  // open (also when it ended by time only): 409 request_not_open. 401 when the staff account was
  // disabled after the guard. No message goes out (ruling R7).
  cancel(call: ContactCall, id: string, reason: string): Promise<void> {
    return this.guarded(call, async () => {
      await call.requireRecentFactor(this.runtime);
      const context = call.auditOf({
        action: 'contact_request.cancel',
        objectType: CONTACT_REQUEST_OBJECT_TYPE,
        objectId: id,
        reason,
        reasonRequired: true,
      });
      try {
        await withAudit(this.runtime.db, context, async (trx) => {
          await this.requestOf(trx, id);
          await endRequest(trx, {
            id,
            state: 'cancelled',
            endedBy: call.actor.id,
            endText: reason,
            now: this.runtime.now(),
          });
        });
      } catch (error) {
        if (error instanceof ContactRequestError) {
          if (error.code === 'not_open') throw new CodedHttpException(409, 'request_not_open');
          // The account was disabled after the guard of the session (R1-115).
          if (error.code === 'staff_not_found') throw new UnauthorizedException();
        }
        throw error;
      }
      this.logger.info(
        {
          event: 'contact_request_cancelled',
          contactRequestId: id,
          staffId: call.actor.id,
          requestId: call.requestId,
        },
        'contact request cancelled',
      );
    });
  }

  private async requestOf(trx: Transaction<unknown>, id: string): Promise<ContactRequest> {
    const request = await findRequest(trx, id);
    if (request === undefined) throw new CodedHttpException(404, 'request_not_found');
    return request;
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row)
  // and 500.
  private async guarded<T>(call: ContactCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'contact_review_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'contact review error',
      );
      throw new InternalServerErrorException();
    }
  }
}
