// The public steps of a contact change request (R1-105, lead decision L6). The answers do not show
// if an account or a request exists (Review Focus 5): each case runs the same SQL statements and
// the same Redis commands in the same order, with a decoy account ID and a decoy code set when
// there is no account, a wrong date of birth, no open request, a wait, a hold or a link. The code
// jobs go into the queue after the answer, so the time of the queue does not show a real request.
// The log lines have only IDs, the event name and the name and the code of an error: never a
// contact value, a code, a registration number or a date of birth.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  AccountRuleError,
  checkDateOfBirth,
  findAccountByLogin,
  type CandidateAccount,
} from '@prb/accounts';
import { errorFields } from '@prb/audit';
import { canComplete, findWaitingOf, type ContactRequest } from '@prb/contact-requests';
import { linkedAccountsOf } from '@prb/duplicates';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import {
  PAIR_COOLDOWN_SECONDS,
  pairAccountKey,
  type PairTarget,
  type PairedCodeService,
} from '@prb/notify';
import { readCandidateApplications } from '@prb/summary';
import type { Request, Response } from 'express';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../../account/account.runtime.js';
import { enforceBotCheck } from '../../account/bot-check.gate.js';
import { parseLoginInput } from '../../account/login-input.js';
import { ACCOUNT_RUNTIME } from '../../account/tokens.js';
import type { AddressLimit } from './address-limit.store.js';
import { CONTACT_ADDRESS_LIMIT, CONTACT_PAIR_CODES } from './tokens.js';

// The 2 values that name the candidate in each public step.
export interface PersonInput {
  registrationNo: string;
  dateOfBirth: string;
}

// The answer of each codes request.
export interface CodesAccepted {
  status: 'accepted';
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

// The account ID of the statements when there is no account. It has the form of a UUID (the reads
// run no statement for another text), and no account has it: an account ID is a random UUID.
export const DECOY_UUID = '00000000-0000-4000-8000-000000000000';

const HELD = 'held';

// The checked values of a person.
interface Person {
  registrationNo: string; // capital letters
  dateOfBirth: string;
  accountKey: string; // the key of the limits: the number and the date together (ruling R2)
}

// The account and its open request that can complete now.
interface Ready {
  account: CandidateAccount;
  request: ContactRequest;
}

interface Found {
  ready: Ready | null;
  blocked: boolean; // a hold or a link
}

type JobList = Awaited<ReturnType<PairedCodeService['issue']>>['jobs'];

// The registration number and the date of birth of the body. Throws BadRequestException (400) for
// each form error, before a read of an account. A mobile number is not a registration number.
function personOf(input: PersonInput, hmacKey: string, now: Date): Person {
  const login = parseLoginInput(input.registrationNo);
  if (login.kind !== 'registration_no') throw new BadRequestException();
  let dateOfBirth: string;
  try {
    dateOfBirth = checkDateOfBirth(input.dateOfBirth, now);
  } catch (error) {
    if (error instanceof AccountRuleError) throw new BadRequestException();
    throw error;
  }
  const { registrationNo } = login;
  return {
    registrationNo,
    dateOfBirth,
    accountKey: pairAccountKey(hmacKey, registrationNo, dateOfBirth),
  };
}

// The recipients of the 2 codes: the new value, or the present value that is not lost.
function pairTargetOf({ account, request }: Ready): PairTarget {
  return {
    requestId: request.id,
    mobile: request.newMobile ?? account.mobile,
    email: request.newEmail ?? account.email,
  };
}

@Injectable()
export class ContactRequestPublicService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(CONTACT_PAIR_CODES) private readonly pairs: PairedCodeService,
    @Inject(CONTACT_ADDRESS_LIMIT) private readonly addressLimit: AddressLimit,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The request of the 2 codes. The answer is the same for each case, also when a limit of the
  // paired code service refuses a new set. Throws CodedHttpException (429 too_many_requests for the
  // address, 428 bot_check_required) and BadRequestException (400).
  codes(
    input: PersonInput & { botCheck?: unknown },
    req: Request,
    res: Response,
  ): Promise<CodesAccepted> {
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { runtime } = this;
      const person = await this.admit(input, req);
      await enforceBotCheck(runtime, this.logger, req, res, 'otp_request', input.botCheck);
      const { ready, blocked } = await this.find(person);
      const target = ready === null || blocked ? null : pairTargetOf(ready);
      const key = this.keyOf(target, person);
      const { jobs } = await this.pairs.issue({ key, accountKey: person.accountKey, target });
      if (jobs.length > 0) {
        setImmediate(() => {
          void this.enqueueCodes(key, jobs, requestId);
        });
      }
      return {
        status: 'accepted',
        expiresInSeconds: runtime.config.otp.otpTtlSeconds,
        resendAfterSeconds: PAIR_COOLDOWN_SECONDS,
      };
    });
  }

  // The first checks of each public step: the limit of the address, then the form of the 2 values.
  private async admit(input: PersonInput, req: Request): Promise<Person> {
    const { config, now } = this.runtime;
    const take = await this.addressLimit.take(clientIpOf(req));
    if (!take.allowed) {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: take.retryAfterSeconds,
      });
    }
    return personOf(input, config.otp.otpHmacKey, now());
  }

  // The 4 reads of each public step. They always run, all of them, in this order.
  private async find(person: Person): Promise<Found> {
    const { db, now } = this.runtime;
    const account = await findAccountByLogin(db, {
      kind: 'registration_no',
      registrationNo: person.registrationNo,
    });
    const accountId = account?.id ?? DECOY_UUID;
    const request = await findWaitingOf(db, accountId);
    const blocked = (await this.blockOf(db, accountId)) !== null;
    const ready =
      account !== undefined &&
      account.dateOfBirth === person.dateOfBirth &&
      request !== undefined &&
      canComplete(request, now())
        ? { account, request }
        : null;
    return { ready, blocked };
  }

  // The reason that stops a change of the account (ruling R3), or null. The 2 reads always run.
  private async blockOf(
    db: Kysely<unknown> | Transaction<unknown>,
    accountId: string,
  ): Promise<'on_hold' | 'linked' | null> {
    const applications = await readCandidateApplications(db, accountId);
    const linked = await linkedAccountsOf(db, accountId);
    if (applications.some((row) => row.applicationState === HELD)) return 'on_hold';
    return linked.length > 0 ? 'linked' : null;
  }

  // The key of the code set: the ID of the request, or a decoy key of the person.
  private keyOf(target: PairTarget | null, person: Person): string {
    return target === null ? `decoy:${person.accountKey}` : target.requestId;
  }

  // Runs after the answer: it never throws. A failure removes the set and its cooldown, so that the
  // candidate can ask again at once.
  private async enqueueCodes(key: string, jobs: JobList, requestId: string | null): Promise<void> {
    try {
      for (const job of jobs) await this.runtime.notifier.enqueue(job);
    } catch (error) {
      this.logger.error(
        { event: 'contact_request_code_enqueue_failed', ...errorFields(error), requestId },
        'contact request code enqueue failed',
      );
      // An error of the clear: the set then ends by its own time.
      await this.pairs.clear(key).catch(() => undefined);
    }
  }

  // Runs work. An error of Redis or of the store gives 1 log line contact_request_failed (the name
  // and the code of the error) and InternalServerErrorException (500): its message and its detail
  // can hold a contact value, and never go to the error filter.
  private async guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'contact_request_failed', ...errorFields(error), requestId },
        'contact request failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
