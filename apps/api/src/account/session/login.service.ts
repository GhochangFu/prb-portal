// The login of a candidate (owner decision 9): the login text is the mobile number or the
// registration number. A wrong login text and a wrong password give the same error, after the same
// hash work: a login with no account verifies the dummy hash. A login writes no PostgreSQL row: it
// writes only log lines, with a masked login text, never the password, the hash or the token.
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { findAccountByLogin, type LoginId } from '@prb/accounts';
import { errorFields } from '@prb/audit';
import { LOGGER } from '@prb/http';
import { maskRecipient } from '@prb/notify';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account.runtime.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';

export interface LoginResult {
  token: string;
  registrationNumber: string;
}

// The characters of a registration number that a log line shows (WBPRB and the year).
const REGISTRATION_SHOWN = 7;
const REGISTRATION_HIDDEN = '*******';

// The login text for a log line: the masked mobile number (98******01), or the first 7 characters
// of the registration number and 7 stars.
export function maskedLogin(login: LoginId): string {
  return login.kind === 'mobile'
    ? maskRecipient('sms', login.mobile)
    : `${login.registrationNo.slice(0, REGISTRATION_SHOWN)}${REGISTRATION_HIDDEN}`;
}

@Injectable()
export class LoginService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // Throws UnauthorizedException (401) for an unknown login and for a wrong password. An error of
  // the store or of Redis gives 1 log line (the name and the code of the error) and
  // InternalServerErrorException (500): its message never goes to the error filter.
  async login(input: {
    login: LoginId;
    password: string;
    ip: string;
    requestId: string | null;
  }): Promise<LoginResult> {
    try {
      return await this.check(input);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'login_error', ...errorFields(error), requestId: input.requestId },
        'login error',
      );
      throw new InternalServerErrorException();
    }
  }

  private async check(input: {
    login: LoginId;
    password: string;
    ip: string;
    requestId: string | null;
  }): Promise<LoginResult> {
    const { hasher, sessions } = this.runtime;
    // The NFC form, with no length rule (pre-flight ruling S4): a password of another length just
    // does not verify.
    const password = input.password.normalize('NFC');
    const fields = {
      loginMasked: maskedLogin(input.login),
      ip: input.ip,
      requestId: input.requestId,
    };
    const account = await findAccountByLogin(this.runtime.db, input.login);
    const verified =
      account === undefined
        ? await hasher.verify(hasher.dummyHash, password).then(() => false)
        : await hasher.verify(account.passwordHash, password);
    if (account === undefined || !verified) {
      this.logger.info({ event: 'login_failed', ...fields }, 'login failed');
      throw new UnauthorizedException();
    }
    const { token } = await sessions.create(account.id);
    this.logger.info({ event: 'login_succeeded', accountId: account.id, ...fields }, 'login');
    return { token, registrationNumber: account.registrationNo };
  }
}
