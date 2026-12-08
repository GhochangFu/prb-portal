// The registration, steps 1 and 2 (owner decision 3): the name, the date of birth and the mobile
// number with its OTP token, then the e-mail address with its OTP token. The draft is only in
// Redis: no step writes a PostgreSQL row before the complete. A taken mobile number or e-mail
// address gives 409 account_exists only after its token is consumed (owner answer Q5, Review Focus
// 5). The log lines have only the masked recipient and the request ID: never the name, the date
// of birth, the full mobile number or e-mail address, a token or the registrationId.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  AccountRuleError,
  accountHasEmail,
  accountHasMobile,
  checkDateOfBirth,
  normalizeName,
} from '@prb/accounts';
import { errorFields } from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import { NotifyError, maskRecipient, normalizeRecipient } from '@prb/notify';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account.runtime.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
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
  start(input: StartInput, requestId: string | null): Promise<StartResult> {
    return this.guarded(requestId, async () => {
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
          requestId,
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

  // An error of Redis or of the store gives 1 log line (the name and the code of the error) and
  // InternalServerErrorException (500): its message never goes to the error filter.
  private async guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T> {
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
}
