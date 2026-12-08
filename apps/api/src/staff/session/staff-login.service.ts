// The login of a staff account (R1-07, design 10 and 16) in 2 steps. Step 1: the e-mail and the
// password. A wrong e-mail, a wrong password and an account that is not active give the same
// error, after the same hash work: a login with no account verifies the dummy hash. Step 2: a TOTP
// code of the authenticator app (RFC 6238, the steps s-1 to s+1, each step 1 time) or a recovery
// code. Only step 2 makes a session. The lock of the password and the lock of the second factor
// count the tries of each account (and of an e-mail with no account) in Redis, and the IP limit
// counts the login requests of 1 IP address. A login writes no PostgreSQL row, except the rehash of
// an old password hash, the use of a recovery code and the audit events (design §14 point 1):
// staff.login, and with no data change staff.login_failed, staff.login_locked and
// staff.second_factor_failed. A request that the lock or the IP limit refuses writes no row. The
// log lines and the audit values have the account ID or the masked e-mail, never the password, a
// code, the hash, a token or the e-mail of a login with no account. It has the shape of
// LoginService of the candidate accounts (apps/api/src/account/session).
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import {
  STAFF_OBJECT_TYPE,
  decryptTotpSecret,
  findStaffByEmail,
  findStaffById,
  maskStaffEmail,
  matchTotpStep,
  recoveryCodeHash,
  updateStaffPassword,
  useRecoveryCode,
  type StaffAccount,
} from '@prb/staff';
import type { Logger } from 'pino';
import type { AuditAction } from '../../audit/request-audit.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import { staffAccountSubject, staffEmailSubject, type AttemptTake } from './attempts.store.js';
import type { PendingRecord } from './pending.store.js';

export interface StaffLoginContext {
  ip: string;
  requestId: string | null;
  // The audit context of a write for the account of the login. The account comes from the store
  // row, never from the body or a header.
  auditOf: (account: Pick<StaffAccount, 'id' | 'role'>, action: AuditAction) => AuditContext;
  // The audit context of a failed step 1 with no account: actorId null, actorRole anonymous.
  anonymousAuditOf: (action: AuditAction) => AuditContext;
}

export interface PendingLogin {
  token: string;
  record: PendingRecord;
}

// The second factor: a TOTP code, or a recovery code in its normal form (normalizeRecoveryCode).
export type SecondFactor = { code: string } | { recoveryCode: string };

// The stored hash changed after the login read it: the rehash does not write over it.
class RehashSkipped extends Error {
  override readonly name = 'RehashSkipped';
}

// The recovery code is not an unused code of the account: the audit row rolls back.
class RecoveryCodeRefused extends Error {
  override readonly name = 'RecoveryCodeRefused';
}

// The session store refused the new session: the use of the recovery code rolls back.
class SessionRefused extends Error {
  override readonly name = 'SessionRefused';
}

// The login is refused with 429 when the take is not allowed.
function enforce(take: AttemptTake): void {
  if (!take.allowed) {
    throw new CodedHttpException(429, 'too_many_requests', {
      retryAfterSeconds: take.retryAfterSeconds,
    });
  }
}

@Injectable()
export class StaffLoginService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // Step 1. Gives the pending token and the next step. email is in its normal form
  // (normalizeStaffEmail). Throws UnauthorizedException (401), CodedHttpException (429
  // too_many_requests, with Retry-After) and InternalServerErrorException (500).
  passwordStep(
    input: { email: string; password: string } & StaffLoginContext,
  ): Promise<{ pendingToken: string; next: 'totp' | 'enrol' }> {
    return this.guarded(input, () => this.checkPassword(input));
  }

  // Step 2. Gives the session token. Throws UnauthorizedException (401), CodedHttpException (401
  // second_factor_invalid, 409 enrolment_required, 429) and InternalServerErrorException (500).
  secondFactor(
    input: {
      pending: PendingLogin;
      factor: SecondFactor;
      previousToken?: string;
    } & StaffLoginContext,
  ): Promise<{ token: string }> {
    return this.guarded(input, () => this.checkSecondFactor(input));
  }

  // The end of step 2 and of the enrolment verify: the session, the end of the pending state, the
  // audit event staff.login, then the change (the write of the enrolment, if any), then the end of
  // the previous session. The session comes before the change, so a refused session (401) writes
  // no row. When the audit write or the change fails, the new session ends: the answer is the
  // HttpException of the change, or 500.
  completeLogin(
    account: StaffAccount,
    input: { pending: PendingLogin; previousToken?: string } & StaffLoginContext,
    change?: () => Promise<void>,
  ): Promise<{ token: string }> {
    return this.guarded(input, () => this.complete(account, input, change));
  }

  // The log out of the session of the token. No session: nothing to do (not an error). Else the
  // session ends in 1 withAudit with the action staff.logout.
  logout(input: { token: string } & StaffLoginContext): Promise<void> {
    return this.guarded(input, () => this.end(input));
  }

  // An HttpException goes to the caller. Any other error (the store, Redis, the key) gives 1 log
  // line (the name and the code of the error) and 500: its message never goes to the error filter.
  private async guarded<T>(
    input: { ip: string; requestId: string | null },
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'staff_login_error',
          ...errorFields(error),
          ip: input.ip,
          requestId: input.requestId,
        },
        'staff login error',
      );
      throw new InternalServerErrorException();
    }
  }

  private async takeIp(ip: string): Promise<void> {
    enforce(await this.runtime.ipLimit.take(ip));
  }

  private async checkPassword(
    input: { email: string; password: string } & StaffLoginContext,
  ): Promise<{ pendingToken: string; next: 'totp' | 'enrol' }> {
    const { db, hasher, sessions, pending, passwordTries, secondFactorTries } = this.runtime;
    // The NFC form. The route already refused more than 256 code points.
    const password = input.password.normalize('NFC');
    const fields = {
      emailMasked: maskStaffEmail(input.email),
      ip: input.ip,
      requestId: input.requestId,
    };
    await this.takeIp(input.ip);
    // The generation of the sessions of the account comes before the read of the hash that the
    // verify uses: a change that commits after that read increases the generation, so the create
    // of the session refuses. A login with no account reads the key of the e-mail and runs the
    // same 2 reads, so the work is the same.
    const known = await findStaffByEmail(db, input.email);
    const generation = await sessions.generation(known?.id ?? staffEmailSubject(input.email));
    const fresh = await findStaffByEmail(db, input.email);
    // The e-mail gives another account (or none) after the read of the generation: a wrong login.
    const account = fresh !== undefined && fresh.id === known?.id ? fresh : undefined;
    const subject =
      account === undefined ? staffEmailSubject(input.email) : staffAccountSubject(account.id);
    if (account !== undefined) {
      // A locked second factor also refuses step 1, with no hash.
      const seconds = await secondFactorTries.lockedSeconds(staffAccountSubject(account.id));
      if (seconds > 0) {
        throw new CodedHttpException(429, 'too_many_requests', { retryAfterSeconds: seconds });
      }
    }
    // The try is taken before the hash: a locked login runs no hash.
    enforce(await passwordTries.take(subject));
    const verified =
      account === undefined
        ? await hasher.verify(hasher.dummyHash, password).then(() => false)
        : await hasher.verify(account.passwordHash, password);
    if (account === undefined || !verified || account.status !== 'active') {
      const { locked } = await passwordTries.fail(subject);
      const accountField = account === undefined ? {} : { accountId: account.id };
      this.logger.info(
        { event: 'staff_login_failed', ...accountField, ...fields },
        'staff login failed',
      );
      // 1 audit event on both paths, so the work of an e-mail with no account is the same. The
      // value has only the masked e-mail, never the e-mail of a login with no account.
      const failure = {
        objectType: STAFF_OBJECT_TYPE,
        objectId: account === undefined ? null : account.id,
        newValue: { emailMasked: fields.emailMasked },
      };
      const contextOf = (action: string): AuditContext =>
        account === undefined
          ? input.anonymousAuditOf({ action, ...failure })
          : input.auditOf(account, { action, ...failure });
      await withAudit(db, contextOf('staff.login_failed'), () => Promise.resolve());
      if (locked) {
        this.logger.warn(
          { event: 'staff_login_locked', ...accountField, ...fields },
          'staff login locked',
        );
        await withAudit(db, contextOf('staff.login_locked'), () => Promise.resolve());
      }
      throw new UnauthorizedException();
    }
    await passwordTries.succeed(subject);
    await this.rehash(account, password, input);
    const { token } = await pending.create(account.id, generation);
    return { pendingToken: token, next: account.totpEnabledAt === null ? 'enrol' : 'totp' };
  }

  private async checkSecondFactor(
    input: {
      pending: PendingLogin;
      factor: SecondFactor;
      previousToken?: string;
    } & StaffLoginContext,
  ): Promise<{ token: string }> {
    const { db, pending, secondFactorTries } = this.runtime;
    await this.takeIp(input.ip);
    const account = await findStaffById(db, input.pending.record.accountId);
    if (account?.status !== 'active') {
      await pending.end(input.pending.token);
      throw new UnauthorizedException();
    }
    const secretEnc = account.totpSecretEnc;
    if (account.totpEnabledAt === null || secretEnc === null) {
      throw new CodedHttpException(409, 'enrolment_required');
    }
    const subject = staffAccountSubject(account.id);
    enforce(await secondFactorTries.take(subject));
    // A recovery code makes the session in the transaction of its use.
    let created: { token: string } | undefined;
    let valid: boolean;
    if ('code' in input.factor) {
      valid = await this.checkCode(account.id, secretEnc, input.factor.code);
    } else {
      created = await this.useRecovery(account, input.factor.recoveryCode, input);
      valid = created !== undefined;
    }
    if (!valid) return this.refuseSecondFactor(account, input);
    await secondFactorTries.succeed(subject);
    if (created === undefined) return this.complete(account, input);
    await pending.end(input.pending.token);
    return this.finish(account, created, input);
  }

  // A wrong second factor of the account of the pending login (step 2 or the enrolment verify):
  // the count of the tries, 1 log line and 1 audit event staff.second_factor_failed. With a new
  // lock also the log line staff_second_factor_locked, the end of the pending state and 1 audit
  // event staff.login_locked. Throws 401 second_factor_invalid, or 500 when a write fails.
  async refuseSecondFactor(
    account: StaffAccount,
    input: { pending: PendingLogin } & StaffLoginContext,
  ): Promise<never> {
    const { db, pending, secondFactorTries } = this.runtime;
    const { locked } = await secondFactorTries.fail(staffAccountSubject(account.id));
    const fields = { accountId: account.id, ip: input.ip, requestId: input.requestId };
    this.logger.info(
      { event: 'staff_second_factor_failed', ...fields },
      'staff second factor failed',
    );
    const failure = { objectType: STAFF_OBJECT_TYPE, objectId: account.id };
    await withAudit(
      db,
      input.auditOf(account, { action: 'staff.second_factor_failed', ...failure }),
      () => Promise.resolve(),
    );
    if (locked) {
      this.logger.warn(
        { event: 'staff_second_factor_locked', ...fields },
        'staff second factor locked',
      );
      await pending.end(input.pending.token);
      await withAudit(
        db,
        input.auditOf(account, {
          action: 'staff.login_locked',
          ...failure,
          newValue: { factor: 'second_factor' },
        }),
        () => Promise.resolve(),
      );
    }
    throw new CodedHttpException(401, 'second_factor_invalid');
  }

  // The code is a code of the steps s-1 to s+1 of the secret of the account, and its step is
  // later than the last accepted step (each code 1 time).
  private async checkCode(accountId: string, secretEnc: string, code: string): Promise<boolean> {
    const { config, now, totpSteps } = this.runtime;
    const secret = decryptTotpSecret(config.totpKey, secretEnc);
    const step = matchTotpStep(secret, code, now().getTime());
    if (step === undefined) return false;
    return totpSteps.accept(accountId, step);
  }

  // The recovery code is an unused code of the account: it is used in 1 withAudit with the action
  // staff.recovery_code_used, and the new session is made in the same transaction, before the
  // commit. Gives the session, or undefined when the code is not valid. A refused session rolls
  // back the use of the code (401). When the commit fails, the new session ends. The audit row has
  // no code.
  private async useRecovery(
    account: StaffAccount,
    normalCode: string,
    input: { pending: PendingLogin } & StaffLoginContext,
  ): Promise<{ token: string } | undefined> {
    const { db, now, recoveryKey, sessions } = this.runtime;
    const codeHash = recoveryCodeHash(recoveryKey, account.id, normalCode);
    const context = input.auditOf(account, {
      action: 'staff.recovery_code_used',
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
    });
    const made: { session?: { token: string } | undefined } = {};
    try {
      return await withAudit(db, context, async (trx) => {
        const used = await useRecoveryCode(trx, { accountId: account.id, codeHash, now: now() });
        // No row changed: the error rolls back the audit row too.
        if (!used) throw new RecoveryCodeRefused();
        made.session = await sessions.create(account.id, input.pending.record.generation);
        if (made.session === undefined) throw new SessionRefused();
        return made.session;
      });
    } catch (error) {
      if (error instanceof RecoveryCodeRefused) return undefined;
      if (made.session !== undefined) await sessions.end(made.session.token);
      if (error instanceof SessionRefused) await this.refuseSession(account, input);
      throw error;
    }
  }

  private async complete(
    account: StaffAccount,
    input: { pending: PendingLogin; previousToken?: string } & StaffLoginContext,
    change?: () => Promise<void>,
  ): Promise<{ token: string }> {
    const created = await this.openSession(account, input);
    return this.finish(account, created, input, change);
  }

  // The new session with the generation of step 1, and the end of the pending state. Throws 401
  // when a change of the account ended its sessions after step 1.
  private async openSession(
    account: StaffAccount,
    input: { pending: PendingLogin } & StaffLoginContext,
  ): Promise<{ token: string }> {
    const { sessions, pending } = this.runtime;
    const created = await sessions.create(account.id, input.pending.record.generation);
    if (created === undefined) return this.refuseSession(account, input);
    await pending.end(input.pending.token);
    return created;
  }

  // A change of the account ended its sessions after step 1: this login makes no session. The
  // pending state ends. Throws 401.
  private async refuseSession(
    account: StaffAccount,
    input: { pending: PendingLogin } & StaffLoginContext,
  ): Promise<never> {
    await this.runtime.pending.end(input.pending.token);
    this.logger.info(
      {
        event: 'staff_login_failed',
        accountId: account.id,
        ip: input.ip,
        requestId: input.requestId,
      },
      'staff login failed',
    );
    throw new UnauthorizedException();
  }

  // The audit event staff.login, then the change (if any), then the end of the previous session.
  // When the audit write or the change fails, the new session ends.
  private async finish(
    account: StaffAccount,
    created: { token: string },
    input: { previousToken?: string } & StaffLoginContext,
    change?: () => Promise<void>,
  ): Promise<{ token: string }> {
    const { db, sessions } = this.runtime;
    const context = input.auditOf(account, {
      action: 'staff.login',
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
    });
    try {
      await withAudit(db, context, () => Promise.resolve());
      if (change !== undefined) await change();
    } catch (error) {
      await sessions.end(created.token);
      throw error;
    }
    // A session cookie of the request is never used again (ASVS 3.3).
    if (input.previousToken !== undefined) await sessions.end(input.previousToken);
    this.logger.info(
      {
        event: 'staff_login_succeeded',
        accountId: account.id,
        ip: input.ip,
        requestId: input.requestId,
      },
      'staff login',
    );
    return created;
  }

  private async end(input: { token: string } & StaffLoginContext): Promise<void> {
    const { db, sessions } = this.runtime;
    const record = await sessions.use(input.token, { touch: false });
    if (record === undefined) return;
    const account = await findStaffById(db, record.accountId);
    if (account === undefined) {
      await sessions.end(input.token);
      return;
    }
    const context = input.auditOf(account, {
      action: 'staff.logout',
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
    });
    await withAudit(db, context, async () => {
      await sessions.end(input.token);
    });
    this.logger.info(
      { event: 'staff_logout', accountId: account.id, ip: input.ip, requestId: input.requestId },
      'staff logout',
    );
  }

  // A new hash with the settings when the stored hash has lower settings. The write changes the
  // row only when the stored hash is still the hash that the login verified. A failure gives 1 log
  // line and does not stop the login.
  private async rehash(
    account: StaffAccount,
    password: string,
    input: StaffLoginContext,
  ): Promise<void> {
    const { hasher, db, now } = this.runtime;
    const fields = { accountId: account.id, ip: input.ip, requestId: input.requestId };
    try {
      if (!hasher.needsRehash(account.passwordHash)) return;
      const passwordHash = await hasher.hash(password);
      const context = input.auditOf(account, {
        action: 'staff.password_rehash',
        objectType: STAFF_OBJECT_TYPE,
        objectId: account.id,
      });
      await withAudit(db, context, async (trx) => {
        const changed = await updateStaffPassword(trx, {
          id: account.id,
          passwordHash,
          expectedHash: account.passwordHash,
          mustChange: 'keep',
          now: now(),
        });
        // No row changed: the error rolls back the audit row too.
        if (!changed) throw new RehashSkipped();
      });
    } catch (error) {
      // Another change of the password came first: its hash stays.
      if (error instanceof RehashSkipped) return;
      this.logger.error(
        { event: 'staff_password_rehash_failed', ...fields, ...errorFields(error) },
        'staff rehash failed',
      );
    }
  }
}
