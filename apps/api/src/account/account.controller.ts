// The data of the account of the session (R1-06): exactly the registration number, the name, the
// date of birth, the mobile number and the e-mail address. No hash and no other column.
import {
  Controller,
  Get,
  Inject,
  InternalServerErrorException,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { findAccountById, type CandidateAccount } from '@prb/accounts';
import { errorFields } from '@prb/audit';
import { LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from './account.runtime.js';
import { sessionOf } from './request.js';
import { ACCOUNT_RUNTIME } from './tokens.js';

export interface AccountView {
  registrationNumber: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}

@Controller('candidate/v1/account')
export class AccountController {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // A session of an account that is not there ends, and the answer is 401. An error of the store
  // or of the end of the session gives 1 log line (the name and the code of the error) and 500: a
  // database message can hold a row value.
  @Get()
  async account(@Req() req: Request): Promise<AccountView> {
    const { token, record } = sessionOf(req);
    let account: CandidateAccount | undefined;
    try {
      account = await findAccountById(this.runtime.db, record.accountId);
    } catch (error) {
      this.logger.error(
        { event: 'account_read_failed', ...errorFields(error), requestId: requestIdOf(req) },
        'account read failed',
      );
      throw new InternalServerErrorException();
    }
    if (account === undefined) {
      try {
        await this.runtime.sessions.end(token);
      } catch (error) {
        this.logger.error(
          { event: 'session_end_failed', ...errorFields(error), requestId: requestIdOf(req) },
          'session end failed',
        );
        throw new InternalServerErrorException();
      }
      throw new UnauthorizedException();
    }
    return {
      registrationNumber: account.registrationNo,
      name: account.name,
      dateOfBirth: account.dateOfBirth,
      mobile: account.mobile,
      email: account.email,
    };
  }
}
