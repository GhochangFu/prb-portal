// The change of the mobile number or the e-mail address of a candidate with a session (design 7
// and 16, owner answers Q5 and Q9). The old value is always the value of the account of the
// session: no body key gives it. A change needs a verification token for the old value and a
// verification token for the new value (purpose contact_change); the 2 tokens are always used
// together, so 1 right token of 2 is not enough. The write changes the value only when the stored
// value is still the old value, in withAudit. A taken new value gives 409 account_exists only after
// the 2 tokens are used (Review Focus 5). After the commit: a change of the mobile number ends the
// other sessions and gives the current session a new token; a change of the e-mail address ends no
// session; the security notices go out. The OTP of a new value comes only after the OTP of the
// current value is verified, and an account has at most 3 different new values in 1 IST day (owner
// answer Q18). The log lines have the account ID, the channel, the target, the IP address and the
// request ID only: never a mobile number, an e-mail address (also not masked), a code or a token.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  ACCOUNT_OBJECT_TYPE,
  AccountConflictError,
  updateContact,
  type CandidateAccount,
} from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import { NotifyError, normalizeRecipient, type Channel } from '@prb/notify';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { auditContextOf } from '../../audit/request-audit.js';
import type { AccountRuntime } from '../account.runtime.js';
import { sendNotices, type Notice } from '../notices.js';
import { sessionAccountOf } from '../request.js';
import type { SessionCookieChange } from '../session/session-cookie.js';
import { rotateOrEndAll, type SessionRecord } from '../session/session.store.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import type { ContactChangeDto, ContactOtpDto, ContactVerifyDto } from './contact-change.dto.js';

// The answer of an OTP request (the body ACC).
export interface ContactOtpAccepted {
  status: 'accepted';
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface ContactVerified {
  verified: true;
  verificationToken: string;
}

// The account of the session, its old value of the channel and the normal new value.
interface ContactTarget {
  account: CandidateAccount;
  token: string; // the session token of the request
  record: SessionRecord;
  oldValue: string;
  newValue: string;
}

const PURPOSE = 'contact_change';

// The result of an OTP request in the log line contact_change_otp.
type OtpLineResult = 'accepted' | 'limited' | 'account_limit' | 'old_token_invalid';

// The stored value changed between the read and the write (a parallel change won): no row
// changed. The error rolls back the audit row too.
class ChangeRefused extends Error {
  override readonly name = 'ChangeRefused';
}

// The reason of a rejected promise as an Error (an error of Redis is an Error).
function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error('unexpected_rejection');
}

function verificationInvalid(): CodedHttpException {
  return new CodedHttpException(422, 'verification_invalid');
}

// The normal form of the new value. Throws BadRequestException (400) when the rules of
// @prb/notify refuse it.
function normalNewValue(channel: Channel, value: string): string {
  try {
    return normalizeRecipient(channel, value);
  } catch (error) {
    if (error instanceof NotifyError) throw new BadRequestException();
    throw error;
  }
}

// The notice of the security notice template for 1 recipient.
function securityNotice(channel: Channel, recipient: string): Notice {
  return {
    templateCode: `account_security_notice_${channel}`,
    channel,
    recipient,
    variables: {},
    purpose: 'account_security_notice',
  };
}

@Injectable()
export class ContactChangeService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The OTP request for the old value (target old) or the new value (target new). The target new
  // needs oldToken, a valid token of the current value (it is checked, not used), and a place in
  // the new values of the account of the IST day (owner answer Q18). When requestOtp limits the
  // request, a place that the request took is given back (owner review 2 M3). A taken new value
  // gives the same answer as a free value. Each request after the checks of the body and of the equal value
  // gives 1 log line contact_change_otp, with no recipient. Throws BadRequestException (400) for a
  // bad new value or a new value equal to the old value, CodedHttpException (422
  // verification_invalid, 429 too_many_requests).
  requestOtp(input: ContactOtpDto, req: Request): Promise<ContactOtpAccepted> {
    const ip = clientIpOf(req);
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { otp, contactValues } = this.runtime;
      const { channel } = input;
      const target = await this.changedTarget(req, channel, input.newValue);
      const line = (result: OtpLineResult): void => {
        this.logger.info(
          {
            event: 'contact_change_otp',
            accountId: target.account.id,
            channel,
            target: input.target,
            result,
            ip,
            requestId,
          },
          'contact change otp',
        );
      };
      // The place of the new value of the IST day that this request took (target new).
      let place: { release(): Promise<void> } | undefined;
      if (input.target === 'new') {
        // The body rule makes oldToken a text for the target new.
        const token = input.oldToken ?? '';
        const valid = await otp.checkVerification({
          purpose: PURPOSE,
          channel,
          recipient: target.oldValue,
          token,
        });
        if (!valid) {
          line('old_token_invalid');
          throw verificationInvalid();
        }
        const take = await contactValues.take({
          accountId: target.account.id,
          channel,
          value: target.newValue,
        });
        if (!take.allowed) {
          line('account_limit');
          throw new CodedHttpException(429, 'too_many_requests', {
            retryAfterSeconds: take.retryAfterSeconds,
          });
        }
        place = take;
      }
      const result = await otp
        .requestOtp({
          purpose: PURPOSE,
          channel,
          recipient: input.target === 'old' ? target.oldValue : target.newValue,
          ip,
        })
        .catch(async (error: unknown) => {
          // An error of requestOtp (of the enqueue or of Redis): no OTP went out, so the place of
          // the day goes back (item gate run 5 G9). An error of the release does not hide the
          // error of requestOtp: the place then comes back at the end of the IST day.
          await place?.release().catch(() => undefined);
          throw error;
        });
      if (result.status === 'limited') {
        // No OTP goes to the value, so it takes no place of the day (owner review 2 M3). An error
        // of the release does not change the 429 into a 500 (owner review 3 item 3): the place
        // then comes back at the end of the IST day.
        await place?.release().catch(() => undefined);
        line('limited');
        // The limit of the day of the codes has its own code: the portal then names the helpdesk (R1-122).
        const code = result.dayLimit ? 'daily_limit_reached' : 'too_many_requests';
        throw new CodedHttpException(429, code, { retryAfterSeconds: result.retryAfterSeconds });
      }
      line('accepted');
      return {
        status: 'accepted',
        expiresInSeconds: result.expiresInSeconds,
        resendAfterSeconds: result.resendAfterSeconds,
      };
    });
  }

  // The verify for the same recipient as the OTP request. Throws BadRequestException (400),
  // CodedHttpException (429 too_many_requests, 422 otp_invalid).
  verifyOtp(input: ContactVerifyDto, req: Request): Promise<ContactVerified> {
    const ip = clientIpOf(req);
    return this.guarded(requestIdOf(req), async () => {
      const target = await this.changedTarget(req, input.channel, input.newValue);
      const result = await this.runtime.otp.verifyOtp({
        purpose: PURPOSE,
        channel: input.channel,
        recipient: input.target === 'old' ? target.oldValue : target.newValue,
        code: input.code,
        ip,
      });
      if ('status' in result) {
        throw new CodedHttpException(429, 'too_many_requests', {
          retryAfterSeconds: result.retryAfterSeconds,
        });
      }
      if (!result.verified) throw new CodedHttpException(422, 'otp_invalid');
      return { verified: true, verificationToken: result.verificationToken };
    });
  }

  // The change. Returns the new session token for a change of mobile ('clear' when its rotation
  // was refused), and 'keep' for a change of e-mail. Throws BadRequestException (400), CodedHttpException (422 verification_invalid, 409
  // account_exists).
  change(input: ContactChangeDto, req: Request): Promise<SessionCookieChange> {
    const requestId = requestIdOf(req);
    const ip = clientIpOf(req);
    return this.guarded(requestId, async () => {
      const { db, otp, now } = this.runtime;
      const { channel } = input;
      const target = await this.changedTarget(req, channel, input.newValue);
      const { account, oldValue, newValue } = target;
      const oldToken = {
        purpose: PURPOSE,
        channel,
        recipient: oldValue,
        token: input.oldToken,
      } as const;
      const newToken = {
        purpose: PURPOSE,
        channel,
        recipient: newValue,
        token: input.newToken,
      } as const;
      const field = channel === 'sms' ? 'mobile' : 'email';
      // The context is made before the use of the tokens: a bad req.ip (400) uses up no token.
      const context = auditContextOf(req, {
        action: 'account.contact_change',
        objectType: ACCOUNT_OBJECT_TYPE,
        objectId: account.id,
        oldValue: { [field]: oldValue },
        newValue: { [field]: newValue },
      });
      // Both tokens are always used, also when the first is not valid or its call fails: a
      // request with 1 right token of 2 uses up the right token too. Then the first error is
      // thrown.
      const [oldUsed, newUsed] = await Promise.allSettled([
        otp.consumeVerification(oldToken),
        otp.consumeVerification(newToken),
      ]);
      if (oldUsed.status === 'rejected') throw toError(oldUsed.reason);
      if (newUsed.status === 'rejected') throw toError(newUsed.reason);
      if (!oldUsed.value || !newUsed.value) throw verificationInvalid();

      try {
        await withAudit(db, context, async (trx) => {
          const changed = await updateContact(trx, {
            id: account.id,
            channel,
            oldValue,
            newValue,
            now: now(),
          });
          if (!changed) throw new ChangeRefused();
        });
      } catch (error) {
        if (error instanceof ChangeRefused) throw verificationInvalid();
        if (error instanceof AccountConflictError) {
          throw new CodedHttpException(409, 'account_exists');
        }
        throw error;
      }
      return this.afterChange(target, channel, ip, requestId);
    });
  }

  // The target of each route: a new value equal to the old value gives 400, before any OTP call
  // (also for a repeat of a change that is done).
  private async changedTarget(
    req: Request,
    channel: Channel,
    newValue: string,
  ): Promise<ContactTarget> {
    const target = await this.targetOf(req, channel, newValue);
    if (target.newValue === target.oldValue) throw new BadRequestException();
    return target;
  }

  // The account of the session, the old value from the account and the normal new value. A bad new
  // value gives 400. The session of an account that is not there ends (401).
  private async targetOf(req: Request, channel: Channel, newValue: string): Promise<ContactTarget> {
    const normal = normalNewValue(channel, newValue);
    const { token, record, account } = await sessionAccountOf(this.runtime, req);
    const oldValue = channel === 'sms' ? account.mobile : account.email;
    return { account, token, record, oldValue, newValue: normal };
  }

  // The steps after the commit (owner answer Q9): for a change of mobile the other sessions end
  // and the current session gets a new token (when the rotation fails, all sessions of the account
  // end; a refused rotation gives 1 log line session_rotate_refused and a cleared cookie, item gate
  // run 4 G5); the notices; the log line. Each step runs, also when an earlier step fails. A
  // failure gives 1 log line contact_change_failed with changeCommitted true (the error of the
  // first failed step) and InternalServerErrorException (500), with no new token.
  private async afterChange(
    target: ContactTarget,
    channel: Channel,
    ip: string,
    requestId: string | null,
  ): Promise<SessionCookieChange> {
    const { sessions } = this.runtime;
    const { account, token, record, oldValue, newValue } = target;
    const failures: unknown[] = [];
    let cookie: SessionCookieChange = 'keep';
    if (channel === 'sms') {
      const rotation = await rotateOrEndAll(sessions, { token, record }, failures);
      if (rotation === 'refused') {
        this.logger.info(
          { event: 'session_rotate_refused', accountId: account.id, requestId },
          'session rotate refused',
        );
        cookie = 'clear';
      } else if (rotation !== undefined) {
        cookie = rotation;
      }
    }
    // A change of mobile: the old and the new number, and the e-mail address of the account
    // (R1-120; a legacy account can have no address: ''). A change of e-mail: the mobile number of
    // the account and the old address.
    const notices =
      channel === 'sms'
        ? [
            securityNotice('sms', oldValue),
            securityNotice('sms', newValue),
            ...(account.email === '' ? [] : [securityNotice('email', account.email)]),
          ]
        : [securityNotice('sms', account.mobile), securityNotice('email', oldValue)];
    await sendNotices(this.runtime, this.logger, notices, requestId);
    this.logger.info(
      { event: 'contact_changed', accountId: account.id, channel, ip, requestId },
      'contact changed',
    );
    if (failures.length > 0) {
      this.logger.error(
        {
          event: 'contact_change_failed',
          ...errorFields(failures[0]),
          changeCommitted: true,
          requestId,
        },
        'contact change failed',
      );
      throw new InternalServerErrorException();
    }
    return cookie;
  }

  // Runs work. An error of Redis or of the store gives 1 log line contact_change_failed (the name
  // and the code of the error) and InternalServerErrorException (500): its message never goes to
  // the error filter.
  private async guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'contact_change_failed', ...errorFields(error), requestId },
        'contact change failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
