// The registration (owner decision 3): step 1 (the name, the date of birth and the mobile number
// with its OTP token), step 2 (the e-mail address with its OTP token) and step 3 (the password: the
// account, the session and the notices). The draft is only in Redis: the complete writes the first
// PostgreSQL row. A taken mobile number or e-mail address gives 409 account_exists only after its
// token is consumed (owner answer Q5, Review Focus 5). The log lines have only the masked recipient,
// the account ID, the IP address and the request ID: never the name, the date of birth, the full
// mobile number or e-mail address, a password, a hash, a token or the registrationId.
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ACCOUNT_OBJECT_TYPE,
  AccountConflictError,
  AccountRuleError,
  accountHasEmail,
  accountHasMobile,
  checkDateOfBirth,
  checkPasswordRules,
  insertAccount,
  normalizeName,
  normalizePassword,
  type CandidateAccount,
} from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import { NotifyError, maskRecipient, normalizeRecipient } from '@prb/notify';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { anonymousAuditContextOf } from '../../audit/request-audit.js';
import type { AccountRuntime } from '../account.runtime.js';
import { sendNotices } from '../notices.js';
import { applyPasswordRules } from '../password-rules.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import type { RegistrationDraft } from './draft.store.js';
import type { RegistrationEmailDto, RegistrationStartDto } from './registration.dto.js';

// The values of step 1 after the rules: the name and the mobile number in their normal forms.
export interface StartInput {
  name: string;
  dateOfBirth: string;
  mobile: string;
  verificationToken: string;
}

// The values of step 2 after the rules: the e-mail address in its normal form.
export interface EmailInput {
  registrationId: string;
  email: string;
  verificationToken: string;
}

export interface StartResult {
  registrationId: string;
  expiresInSeconds: number;
}

export interface CompleteResult {
  registrationNumber: string;
  token: string; // the session token, only for the cookie
}

// The values of a request for the log lines.
export interface RequestFields {
  ip: string;
  requestId: string | null;
}

// The value of a rule, or 400 when the rule refuses it. The error has no part of the value.
function ruled<T>(rule: () => T): T {
  try {
    return rule();
  } catch (error) {
    if (error instanceof AccountRuleError || error instanceof NotifyError) {
      throw new BadRequestException();
    }
    throw error;
  }
}

// The NFC form of the password, after the password rules with the data of the draft. Throws
// CodedHttpException (422) with the code of the rule: password_too_short, password_too_long or
// password_personal_data.
function ruledPassword(password: string, draft: RegistrationDraft): string {
  return applyPasswordRules(() => {
    const normal = normalizePassword(password);
    checkPasswordRules(normal, draft);
    return normal;
  });
}

// The draft without the e-mail address.
function withoutEmail(draft: RegistrationDraft): RegistrationDraft {
  return {
    name: draft.name,
    dateOfBirth: draft.dateOfBirth,
    mobile: draft.mobile,
    expiresAt: draft.expiresAt,
  };
}

@Injectable()
export class RegistrationService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The rules of step 1. Throws BadRequestException (400).
  startInput(body: RegistrationStartDto): StartInput {
    return {
      name: ruled(() => normalizeName(body.name)),
      dateOfBirth: ruled(() => checkDateOfBirth(body.dateOfBirth, this.runtime.now())),
      mobile: ruled(() => normalizeRecipient('sms', body.mobile)),
      verificationToken: body.verificationToken,
    };
  }

  // The rules of step 2. Throws BadRequestException (400).
  emailInput(body: RegistrationEmailDto): EmailInput {
    return {
      registrationId: body.registrationId,
      email: ruled(() => normalizeRecipient('email', body.email)),
      verificationToken: body.verificationToken,
    };
  }

  // Step 1, after the bot check. Throws CodedHttpException: 422 verification_invalid, 409
  // account_exists.
  start(input: StartInput, fields: RequestFields): Promise<StartResult> {
    return this.guarded(fields.requestId, async () => {
      const { otp, db, drafts } = this.runtime;
      const consumed = await otp.consumeVerification({
        purpose: 'registration',
        channel: 'sms',
        recipient: input.mobile,
        token: input.verificationToken,
      });
      if (!consumed) throw new CodedHttpException(422, 'verification_invalid');
      if (await accountHasMobile(db, input.mobile)) {
        throw new CodedHttpException(409, 'account_exists');
      }
      const created = await drafts.create({
        name: input.name,
        dateOfBirth: input.dateOfBirth,
        mobile: input.mobile,
      });
      this.logger.info(
        {
          event: 'registration_started',
          recipientMasked: maskRecipient('sms', input.mobile),
          ip: fields.ip,
          requestId: fields.requestId,
        },
        'registration started',
      );
      return created;
    });
  }

  // Step 2. The token is consumed only for a draft that exists, and a taken address does not
  // change the draft. Throws CodedHttpException: 422 registration_expired, 422
  // verification_invalid, 409 account_exists.
  setEmail(input: EmailInput, requestId: string | null): Promise<void> {
    return this.guarded(requestId, async () => {
      const { otp, db, drafts } = this.runtime;
      if ((await drafts.read(input.registrationId)) === undefined) {
        throw new CodedHttpException(422, 'registration_expired');
      }
      const consumed = await otp.consumeVerification({
        purpose: 'registration',
        channel: 'email',
        recipient: input.email,
        token: input.verificationToken,
      });
      if (!consumed) throw new CodedHttpException(422, 'verification_invalid');
      if (await accountHasEmail(db, input.email)) {
        throw new CodedHttpException(409, 'account_exists');
      }
      if (!(await drafts.setEmail(input.registrationId, input.email))) {
        throw new CodedHttpException(422, 'registration_expired');
      }
    });
  }

  // Step 3. A refused password keeps the draft. The claim takes the draft in 1 step, so only 1
  // complete of a draft makes an account. Throws CodedHttpException: 422 registration_expired, 422
  // registration_incomplete, 422 password_too_short | password_too_long | password_personal_data,
  // 409 account_exists.
  complete(
    input: { registrationId: string; password: string; previousToken?: string },
    req: Request,
  ): Promise<CompleteResult> {
    const requestId = requestIdOf(req);
    return this.guarded(requestId, async () => {
      const { drafts, hasher, db, now, sessions } = this.runtime;
      const { registrationId } = input;
      const ip = clientIpOf(req);
      const draft = await drafts.read(registrationId);
      if (draft === undefined) throw new CodedHttpException(422, 'registration_expired');
      if (draft.email === undefined) throw new CodedHttpException(422, 'registration_incomplete');
      const password = ruledPassword(input.password, draft);
      // The ID of the new account is made here, so the audit context has it as the objectId. The
      // context is made before the claim: a bad req.ip (400) does not take the draft.
      const id = randomUUID();
      const context = anonymousAuditContextOf(req, {
        action: 'account.register',
        objectType: ACCOUNT_OBJECT_TYPE,
        objectId: id,
      });
      const claimed = await drafts.claim(registrationId);
      if (claimed === undefined) throw new CodedHttpException(422, 'registration_expired');
      const { email } = claimed;
      // Another complete of the draft lost its e-mail address to a taken address in the meantime.
      if (email === undefined) {
        await drafts.restore(registrationId, claimed);
        throw new CodedHttpException(422, 'registration_incomplete');
      }

      let account: CandidateAccount;
      let generation: string;
      try {
        const passwordHash = await hasher.hash(password);
        // The generation of the sessions of the new account, before the commit, as at the login
        // (owner review 2 M4): an end of all sessions of the account after the commit refuses the
        // session. No end can come before the commit: the account is not there.
        generation = await sessions.generation(id);
        account = await withAudit(
          db,
          context,
          (trx) =>
            insertAccount(trx, {
              id,
              name: claimed.name,
              dateOfBirth: claimed.dateOfBirth,
              mobile: claimed.mobile,
              email,
              passwordHash,
              now: now(),
            }),
          {
            newValue: (a) => ({
              registrationNumber: a.registrationNo,
              mobile: a.mobile,
              email: a.email,
            }),
          },
        );
      } catch (error) {
        if (error instanceof AccountConflictError) {
          // Another account took the e-mail address in the meantime: the draft comes back without
          // it, so a new e-mail step can complete it. A taken mobile number ends the draft.
          if (error.field === 'email') await drafts.restore(registrationId, withoutEmail(claimed));
          throw new CodedHttpException(409, 'account_exists');
        }
        await this.restoreAfter(registrationId, claimed);
        throw error;
      }

      return this.afterCommit(account, generation, input.previousToken, ip, requestId);
    });
  }

  // The steps after the commit: the session, the 2 notices with the registration number, the log
  // line. Each step runs, also when the session fails. A failure gives 1 log line
  // registration_failed with changeCommitted true and InternalServerErrorException (500), with no
  // session cookie. When the generation changed after the commit (a password reset of the new
  // account ended its sessions), the answer is 401 with no session cookie (owner review 2 M4).
  // After the new session exists, the session of the cookie of the request ends (owner review 2
  // M7, ASVS 3.3); an error of that end is a failure of the session step.
  private async afterCommit(
    account: CandidateAccount,
    generation: string,
    previousToken: string | undefined,
    ip: string,
    requestId: string | null,
  ): Promise<CompleteResult> {
    const { sessions } = this.runtime;
    let token: string | undefined;
    let refused = false;
    let failure: unknown;
    try {
      const created = await sessions.create(account.id, generation);
      if (created === undefined) refused = true;
      else {
        if (previousToken !== undefined) await sessions.end(previousToken);
        token = created.token;
      }
    } catch (error) {
      failure = error;
    }
    const variables = { registrationNumber: account.registrationNo };
    await sendNotices(
      this.runtime,
      this.logger,
      [
        {
          templateCode: 'account_registered_sms',
          channel: 'sms',
          recipient: account.mobile,
          variables,
          purpose: 'account_registered',
        },
        {
          templateCode: 'account_registered_email',
          channel: 'email',
          recipient: account.email,
          variables,
          purpose: 'account_registered',
        },
      ],
      requestId,
    );
    this.logger.info(
      { event: 'registration_completed', accountId: account.id, ip, requestId },
      'registration completed',
    );
    if (refused) throw new UnauthorizedException();
    if (token === undefined) {
      this.logger.error(
        {
          event: 'registration_failed',
          ...errorFields(failure),
          changeCommitted: true,
          requestId,
        },
        'registration failed',
      );
      throw new InternalServerErrorException();
    }
    return { registrationNumber: account.registrationNo, token };
  }

  // Runs work. An error of Redis, of the store or of the gate gives 1 log line registration_failed
  // (the name and the code of the error) and InternalServerErrorException (500): its message never
  // goes to the error filter. afterCommit writes the other log line registration_failed (with
  // changeCommitted).
  async guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'registration_failed', ...errorFields(error), requestId },
        'registration failed',
      );
      throw new InternalServerErrorException();
    }
  }

  // Puts the draft back after an error of the hash or of the write, with its old end. The caller
  // throws the first error, so the log line has that error. An error of this restore is not
  // reported: the person can start the registration again.
  private async restoreAfter(registrationId: string, draft: RegistrationDraft): Promise<void> {
    try {
      await this.runtime.drafts.restore(registrationId, draft);
    } catch {
      // The first error goes to the log line.
    }
  }
}
