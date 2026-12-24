// The create of a contact change request (R1-105): a staff member asks for a new mobile number or
// e-mail address of a candidate who lost the old one. The account does not change here.
//
// The order is the guard (design D3, D5). Transaction 1 writes the request with no time of a
// warning: such a request can never complete (the state functions refuse it). Then the warnings to
// the old values go into the queue. Transaction 2 writes the time of the warnings, and the wait of
// a request for both values starts. A warning that does not come into the queue makes the request
// invalid, and a stop of the process between the 2 transactions leaves a request that cannot
// complete. Only after that the e-mail that tells how to confirm goes out, best effort.
//
// Each transaction has 1 audit event with masked values and no proof reference. No log line has a
// contact value, the proof reference or the reason.
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { accountHasEmail, accountHasMobile, findAccountContacts } from '@prb/accounts';
import { endOfIstDay, errorFields, istClock, istDay, withAudit } from '@prb/audit';
import {
  CONTACT_REQUEST_OBJECT_TYPE,
  ContactRequestError,
  endRequest,
  markWarned,
  openRequest,
  requestAuditValue,
  type ContactRequest,
  type CreateInput,
} from '@prb/contact-requests';
import { linkedAccountsOf } from '@prb/duplicates';
import { CodedHttpException, LOGGER } from '@prb/http';
import { readCandidateApplications } from '@prb/summary';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import { sendNotices, type Notice } from '../../account/notices.js';
import type { StaffRuntime } from '../../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../../staff/tokens.js';
import type { ContactCall } from './contact-call.js';
import type { CreateAnswer } from './contact-request.dto.js';

const WARNING_PURPOSE = 'contact_request_warning';
const MESSAGE_PURPOSE = 'contact_request_message';
const MINUTE_MS = 60_000;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

// '29 Dec 2026, 12:00 IST'. The time goes up to the next full minute: before the shown time no
// code goes out.
function istText(at: Date): string {
  const clock = istClock(new Date(Math.ceil(at.getTime() / MINUTE_MS) * MINUTE_MS));
  const month = MONTHS[Number(clock.slice(5, 7)) - 1] ?? '';
  return `${String(Number(clock.slice(8, 10)))} ${month} ${clock.slice(0, 4)}, ${clock.slice(11, 16)} IST`;
}

// The HTTP error of a refusal of a state function.
function refusalOf(error: ContactRequestError, now: Date): HttpException {
  switch (error.code) {
    case 'open':
      return new CodedHttpException(409, 'request_open');
    case 'not_open':
      return new CodedHttpException(409, 'request_not_open');
    case 'daily_limit': {
      // The next IST day has a new count.
      const left = endOfIstDay(istDay(now)).getTime() - now.getTime();
      return new CodedHttpException(429, 'daily_limit_reached', {
        retryAfterSeconds: Math.max(1, Math.ceil(left / 1000)),
      });
    }
    case 'email_required':
      return new CodedHttpException(409, 'email_required');
    case 'candidate_not_found':
      return new CodedHttpException(404, 'candidate_not_found');
    case 'bad_input':
      return new BadRequestException();
    // The account was disabled after the guard of the session (R1-115): the answer of the guard.
    case 'staff_not_found':
      return new UnauthorizedException();
    default:
      throw error;
  }
}

// The warnings to the 2 old values, also to the value that is not lost. A legacy account can have
// no e-mail address.
function warningsOf(request: ContactRequest): Notice[] {
  const common = { variables: {}, purpose: WARNING_PURPOSE };
  const sms = { ...common, channel: 'sms' as const, recipient: request.oldMobile };
  const warnings: Notice[] = [{ ...sms, templateCode: 'contact_request_warning_sms_en' }];
  if (request.oldEmail !== '') {
    warnings.push({
      ...common,
      channel: 'email',
      recipient: request.oldEmail,
      templateCode: 'contact_request_warning_email',
    });
  }
  return warnings;
}

// The message to the candidate: how to confirm the change. It has the portal address, so it goes
// only by e-mail (owner answer Q13): to the present address when only the mobile number is lost,
// else to the new one. A request for both values also shows the end of the wait.
function messageOf(request: ContactRequest, completableFrom: Date, portalAddress: string): Notice {
  const waits = request.lost === 'both';
  return {
    channel: 'email',
    recipient: request.newEmail ?? request.oldEmail,
    templateCode: waits ? 'contact_request_message_wait_email' : 'contact_request_message_email',
    variables: waits
      ? { portalAddress, completableFrom: istText(completableFrom) }
      : { portalAddress },
    purpose: MESSAGE_PURPOSE,
  };
}

@Injectable()
export class ContactRequestService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The recent second factor comes first, before any read: 403 second_factor_required.
  // 400, 404 candidate_not_found, 409 account_exists (with the field), account_on_hold,
  // account_linked, request_open, request_not_open and email_required, 429 daily_limit_reached (no
  // row, no audit event and no job), and 503 notice_failed (the request is invalid). 401 when the
  // staff account was disabled after the guard. A disable after transaction 1 ends the request: 409
  // request_not_open.
  create(call: ContactCall, input: CreateInput): Promise<CreateAnswer> {
    return this.guarded(call, async () => {
      await call.requireRecentFactor(this.runtime);
      const opened = await this.open(call, input);
      await this.warn(call, opened);
      const request = await this.markWarned(call, opened.id);
      const { completableFrom } = request;
      if (completableFrom === null) throw new Error('contact_request_state_invalid');
      await sendNotices(
        this.runtime,
        this.logger,
        [messageOf(request, completableFrom, this.runtime.config.portalOrigin)],
        call.requestId,
      );
      this.logger.info(
        {
          event: 'contact_request_created',
          contactRequestId: request.id,
          candidateId: request.accountId,
          staffId: call.actor.id,
          lost: request.lost,
          requestId: call.requestId,
        },
        'contact request created',
      );
      return {
        id: request.id,
        state: 'waiting',
        completableFrom: completableFrom.toISOString(),
        expiresAt: request.expiresAt.toISOString(),
      };
    });
  }

  // Transaction 1: the checks, the row with no time of a warning, and the audit event.
  private async open(call: ContactCall, input: CreateInput): Promise<ContactRequest> {
    const id = randomUUID();
    const now = this.runtime.now();
    const context = call.auditOf({
      action: 'contact_request.create',
      objectType: CONTACT_REQUEST_OBJECT_TYPE,
      objectId: id,
      reason: input.reason,
      reasonRequired: true,
    });
    try {
      return await withAudit(
        this.runtime.db,
        context,
        async (trx) => {
          await this.check(trx, input);
          return openRequest(trx, {
            id,
            accountId: input.candidateId,
            lost: input.lost,
            ...(input.newMobile === undefined ? {} : { newMobile: input.newMobile }),
            ...(input.newEmail === undefined ? {} : { newEmail: input.newEmail }),
            proofKind: input.proofKind,
            proofReference: input.proofReference,
            reason: input.reason,
            requestedBy: call.actor.id,
            ...(input.replaces === undefined ? {} : { replaces: input.replaces }),
            dailyLimit: this.runtime.config.contactChangeDailyLimit,
            now,
          });
        },
        {
          newValue: (request) => ({
            candidateId: request.accountId,
            lost: request.lost,
            proofKind: request.proofKind,
            ...requestAuditValue(request),
            replaces: input.replaces ?? null,
          }),
        },
      );
    } catch (error) {
      if (error instanceof ContactRequestError) throw refusalOf(error, now);
      throw error;
    }
  }

  // The account exists, the new values are free, and no hold and no duplicate link is open. The
  // state functions check the present values again under the lock of the account row.
  private async check(trx: Transaction<unknown>, input: CreateInput): Promise<void> {
    const { candidateId, newMobile, newEmail } = input;
    const [account] = await findAccountContacts(trx, { by: 'id', id: candidateId });
    if (account === undefined) throw new CodedHttpException(404, 'candidate_not_found');
    if (newMobile === account.mobile || newEmail === account.email) throw new BadRequestException();
    if (newMobile !== undefined && (await accountHasMobile(trx, newMobile))) {
      throw new CodedHttpException(409, 'account_exists', { details: { field: 'mobile' } });
    }
    if (newEmail !== undefined && (await accountHasEmail(trx, newEmail))) {
      throw new CodedHttpException(409, 'account_exists', { details: { field: 'email' } });
    }
    const applications = await readCandidateApplications(trx, candidateId);
    if (applications.some((row) => row.applicationState === 'held')) {
      throw new CodedHttpException(409, 'account_on_hold');
    }
    if ((await linkedAccountsOf(trx, candidateId)).length > 0) {
      throw new CodedHttpException(409, 'account_linked');
    }
  }

  // Each warning must come into the queue (not best effort). An error makes the request invalid,
  // then 503 notice_failed.
  private async warn(call: ContactCall, request: ContactRequest): Promise<void> {
    try {
      for (const warning of warningsOf(request)) await this.runtime.notifier.enqueue(warning);
    } catch (error) {
      this.logger.error(
        {
          event: 'contact_request_notice_failed',
          contactRequestId: request.id,
          ...errorFields(error),
          requestId: call.requestId,
        },
        'contact request notice failed',
      );
      await this.invalidate(call, request.id);
      throw new CodedHttpException(503, 'notice_failed');
    }
  }

  // The request without its warnings becomes invalid. An error here gives 1 log line and does not
  // change the answer: the row has no time of a warning, so it cannot complete. A request that is
  // not open (another request replaced it) needs no change.
  private async invalidate(call: ContactCall, id: string): Promise<void> {
    const context = call.auditOf({
      action: 'contact_request.invalidate',
      objectType: CONTACT_REQUEST_OBJECT_TYPE,
      objectId: id,
      newValue: { state: 'invalid', endReason: 'notice_failed' },
    });
    try {
      await withAudit(this.runtime.db, context, (trx) =>
        endRequest(trx, {
          id,
          state: 'invalid',
          endReason: 'notice_failed',
          now: this.runtime.now(),
        }),
      );
    } catch (error) {
      if (error instanceof ContactRequestError && error.code === 'not_open') return;
      this.logger.error(
        {
          event: 'contact_request_invalidate_failed',
          contactRequestId: id,
          ...errorFields(error),
          requestId: call.requestId,
        },
        'contact request invalidate failed',
      );
    }
  }

  // Transaction 2: the time of the warnings. The wait of a request for both values starts now.
  private async markWarned(call: ContactCall, id: string): Promise<ContactRequest> {
    const now = this.runtime.now();
    const context = call.auditOf({
      action: 'contact_request.warn',
      objectType: CONTACT_REQUEST_OBJECT_TYPE,
      objectId: id,
    });
    try {
      return await withAudit(this.runtime.db, context, (trx) => markWarned(trx, id, now), {
        newValue: (request) => ({
          warnedAt: request.warnedAt?.toISOString() ?? null,
          completableFrom: request.completableFrom?.toISOString() ?? null,
        }),
      });
    } catch (error) {
      if (error instanceof ContactRequestError) throw refusalOf(error, now);
      throw error;
    }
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
          event: 'contact_request_admin_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'contact request admin error',
      );
      throw new InternalServerErrorException();
    }
  }
}
