// The data of the account of the session (R1-06): exactly the registration number, the name, the
// date of birth, the mobile number and the e-mail address. No hash and no other column.
import {
  Controller,
  Get,
  HttpException,
  Inject,
  InternalServerErrorException,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { findAccountById, sessionEnded, type CandidateAccount } from '@prb/accounts';
import { errorFields } from '@prb/audit';
import { LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from './account.runtime.js';
import { endSessionOfMissingAccount, sessionOf } from './request.js';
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
    if (account === undefined) return this.endSession(req, token);
    // A staff lock (R1-116) after the check of LoginGuard.
    if (sessionEnded(account.access, record.createdAt)) throw new UnauthorizedException();
    return {
      registrationNumber: account.registrationNo,
      name: account.name,
      dateOfBirth: account.dateOfBirth,
      mobile: account.mobile,
      email: account.email,
    };
  }

  // The session of an account that is not there ends, then 401 (endSessionOfMissingAccount). An
  // error of Redis at the end gives 1 log line session_end_failed and 500.
  private async endSession(req: Request, token: string): Promise<never> {
    try {
      return await endSessionOfMissingAccount(this.runtime.sessions, token);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'session_end_failed', ...errorFields(error), requestId: requestIdOf(req) },
        'session end failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
