// The login of a candidate (owner decision 9): the login text is the mobile number or the
// registration number. A wrong login text and a wrong password give the same error, after the same
// hash work: a login with no account verifies the dummy hash. The login lock (owner value: locked
// 900 s after 5 wrong tries) counts the tries of an account and of a login text with no account in
// the same way, in Redis. A login writes no PostgreSQL row, except the rehash of an old password
// hash (owner answer Q13). The log lines have a masked login text, never the password, the hash or
// the token.
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ACCOUNT_OBJECT_TYPE,
  findAccountByLogin,
  updatePasswordHash,
  type CandidateAccount,
  type LoginId,
} from '@prb/accounts';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import { maskRecipient } from '@prb/notify';
import type { Logger } from 'pino';
import type { AuditAction } from '../../audit/request-audit.js';
import type { AccountRuntime } from '../account.runtime.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import { accountSubject, loginSubject } from './login-attempts.store.js';

export interface LoginResult {
  token: string;
  registrationNumber: string;
}

export interface LoginInput {
  login: LoginId;
  password: string;
  ip: string;
  requestId: string | null;
  // The session token of the cookie of the request, if any. It is never used again: it ends after
  // the new session exists (ASVS 3.3).
  previousToken?: string;
  // The audit context of a write of the account of the login (the rehash). The actor is the
  // account of accountId.
  auditOf: (accountId: string, action: AuditAction) => AuditContext;
}

// The characters of a registration number that a log line shows (WBPRB and the year).
const REGISTRATION_SHOWN = 7;
const REGISTRATION_HIDDEN = '*******';

// The stored hash changed after the login read it (another change of the password): the rehash
// does not write over it.
class RehashSkipped extends Error {
  override readonly name = 'RehashSkipped';
}

// The login text for a log line: the masked mobile number (98******01), or the first 7 characters
// of the registration number and 7 stars.
function maskedLogin(login: LoginId): string {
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

  // Throws UnauthorizedException (401) for an unknown login and for a wrong password, and
  // CodedHttpException (429 too_many_requests, with Retry-After) for a locked login. An error of
  // the store or of Redis gives 1 log line (the name and the code of the error) and
  // InternalServerErrorException (500): its message never goes to the error filter.
  async login(input: LoginInput): Promise<LoginResult> {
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

  private async check(input: LoginInput): Promise<LoginResult> {
    const { hasher, sessions, attempts } = this.runtime;
    // The NFC form, with no length rule (pre-flight ruling S4): a password of another length just
    // does not verify.
    const password = input.password.normalize('NFC');
    const fields = {
      loginMasked: maskedLogin(input.login),
      ip: input.ip,
      requestId: input.requestId,
    };
    // The generation of the sessions of the account comes before the read of the hash that the
    // verify uses (owner review 2 M4, item gate run 4 G4): a reset or a change that commits after
    // that read increases the generation after this read, so create refuses. The key of the
    // generation needs the account ID: the first read gives the ID, the second read gives the
    // hash. A login with no account reads the key of the login subject and runs the same 2 reads,
    // so the work is the same.
    const known = await findAccountByLogin(this.runtime.db, input.login);
    const generation = await sessions.generation(
      known === undefined ? loginSubject(input.login) : known.id,
    );
    const fresh = await findAccountByLogin(this.runtime.db, input.login);
    // The login text gives another account (or none) after the read of the generation: the
    // generation is not the generation of that account, so the login is a wrong login.
    const account = fresh !== undefined && fresh.id === known?.id ? fresh : undefined;
    const subject = account === undefined ? loginSubject(input.login) : accountSubject(account.id);
    // The try is taken before the hash: a locked login runs no hash.
    const take = await attempts.take(subject);
    if (!take.allowed) {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: take.retryAfterSeconds,
      });
    }
    const verified =
      account === undefined
        ? await hasher.verify(hasher.dummyHash, password).then(() => false)
        : await hasher.verify(account.passwordHash, password);
    if (account === undefined || !verified) {
      const { locked } = await attempts.fail(subject);
      this.logger.info({ event: 'login_failed', ...fields }, 'login failed');
      if (locked) {
        const accountField = account === undefined ? {} : { accountId: account.id };
        this.logger.warn({ event: 'login_locked', ...accountField, ...fields }, 'login locked');
      }
      throw new UnauthorizedException();
    }
    await attempts.succeed(subject);
    await this.rehash(account, password, input);
    const created = await sessions.create(account.id, generation);
    if (created === undefined) {
      // A password reset, a password change or a change of mobile ended the sessions of the
      // account after the read of the generation: this login makes no session (owner review 2
      // M4).
      this.logger.info(
        { event: 'login_session_refused', accountId: account.id, ...fields },
        'login session refused',
      );
      throw new UnauthorizedException();
    }
    const { token } = created;
    await this.endPrevious(input);
    this.logger.info({ event: 'login_succeeded', accountId: account.id, ...fields }, 'login');
    return { token, registrationNumber: account.registrationNo };
  }

  // The previous session ends before the log line login_succeeded. An error of Redis gives 1 log
  // line session_end_failed and 500: the answer sets no new cookie.
  private async endPrevious(input: LoginInput): Promise<void> {
    if (input.previousToken === undefined) return;
    try {
      await this.runtime.sessions.end(input.previousToken);
    } catch (error) {
      this.logger.error(
        { event: 'session_end_failed', ...errorFields(error), requestId: input.requestId },
        'session end failed',
      );
      throw new InternalServerErrorException();
    }
  }

  // A new hash with the settings when the stored hash has lower settings (owner answer Q13). The
  // write changes the row only when the stored hash is still the hash that the login verified.
  // password_changed_at does not change. A failure gives 1 log line and does not stop the login.
  private async rehash(
    account: CandidateAccount,
    password: string,
    input: LoginInput,
  ): Promise<void> {
    const { hasher, db, now } = this.runtime;
    const fields = { accountId: account.id, requestId: input.requestId };
    try {
      if (!hasher.needsRehash(account.passwordHash)) return;
      const passwordHash = await hasher.hash(password);
      const context = input.auditOf(account.id, {
        action: 'account.password_rehash',
        objectType: ACCOUNT_OBJECT_TYPE,
        objectId: account.id,
      });
      await withAudit(db, context, async (trx) => {
        const changed = await updatePasswordHash(trx, {
          id: account.id,
          passwordHash,
          now: now(),
          expected: { passwordHash: account.passwordHash },
          setChangedAt: false,
        });
        // No row changed: the error rolls back the audit row too.
        if (!changed) throw new RehashSkipped();
      });
    } catch (error) {
      if (error instanceof RehashSkipped) {
        this.logger.info({ event: 'password_rehash_skipped', ...fields }, 'rehash skipped');
        return;
      }
      this.logger.error(
        { event: 'password_rehash_failed', ...fields, ...errorFields(error) },
        'rehash failed',
      );
    }
  }
}
