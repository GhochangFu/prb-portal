// The login of a staff account (R1-07, design 10 and 16) in 2 steps. Step 1: the e-mail and the
// password. A wrong e-mail, a wrong password, an account that is not active, a vle_operator
// account (design §5.1) and an expired first password (design §16) give the same error, after the
// same hash work: a login with no account verifies the dummy hash. Step 2: a TOTP
// code of the authenticator app (RFC 6238, the steps s-1 to s+1, each step 1 time) or a recovery
// code. Only step 2 makes a session. The login limit of the password (R1-46) counts the tries of
// each account (and of an e-mail with no account) in Redis: a growing delay for the account and 1 IP
// address, and a short lock of the account for all IP addresses. A refused step 1 verifies the dummy
// hash, so its work is the same. Each new delay or lock writes 1 audit event staff.login_locked
// with { scope, seconds }. The lock of the second factor counts the wrong codes of each account, and
// the IP limit counts the login requests of 1 IP address. A login writes no PostgreSQL row, except the rehash of
// an old password hash, the use of a recovery code and the audit events (design §14 point 1). Each
// session has exactly 1 login event: staff.login for a TOTP code, or the event of the change in
// the same transaction (staff.recovery_code_used, staff.totp_enrolled). With no data change also
// staff.login_failed, staff.login_locked and staff.second_factor_failed. A request that the lock
// or the IP limit refuses writes no row. The trusted devices (R1-70): the account lock of step 1
// does not refuse a device with a valid trust of the account; a trusted try is still a try, and
// the pair delay, the IP limit, the second-factor lock and step 2 still apply. Only the answer that
// makes the session (step 2 or the enrolment verify) sets a new trust. The log lines and the audit
// values have the account ID or the masked e-mail, never the password, a code, the hash, a token,
// a trust cookie value or the e-mail of a login with no account. It has the shape of LoginService
// of the candidate accounts (apps/api/src/account/session).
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
  hasUnusedRecoveryCode,
  maskStaffEmail,
  matchTotpStep,
  recoveryCodeHash,
  updateStaffPassword,
  useRecoveryCode,
  type StaffAccount,
} from '@prb/staff';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../../audit/request-audit.js';
import type { TrustAccount } from '../../common/login-trust/login-trust.store.js';
import { canLogIn } from '../access-rule.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import {
  auditLockOnce,
  type LimitTake,
  type NewLock,
} from '../../common/login-limit/login-limit.store.js';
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

// The 1 audit event of a login, and the change in its transaction. action is staff.login for a
// TOTP code, else the action of the change, with a newValue that records the login (no secret, no
// code). write throws to refuse the login: then the transaction rolls back.
export interface LoginChange {
  action: 'staff.login' | 'staff.recovery_code_used' | 'staff.totp_enrolled';
  newValue?: Record<string, unknown>;
  write?: (trx: Transaction<unknown>) => Promise<void>;
}

// The account has a system-made first password whose end is now or earlier.
export function firstPasswordExpired(account: StaffAccount, now: Date): boolean {
  const end = account.firstPasswordExpiresAt;
  return account.passwordMustChange && end !== null && end.getTime() <= now.getTime();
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
  // trustToken: the checked token of the trust cookie of the request (R1-70), if any.
  passwordStep(
    input: { email: string; password: string; trustToken?: string } & StaffLoginContext,
  ): Promise<{ pendingToken: string; next: 'totp' | 'enrol' }> {
    return this.guarded(input, () => this.checkPassword(input));
  }

  // Step 2. Gives the session token and the value of the new trust cookie (R1-70; absent when the
  // trust write failed or was refused). Throws UnauthorizedException (401), CodedHttpException
  // (401 second_factor_invalid, 409 enrolment_required, 429) and InternalServerErrorException
  // (500).
  secondFactor(
    input: {
      pending: PendingLogin;
      factor: SecondFactor;
      previousToken?: string;
      trustToken?: string;
    } & StaffLoginContext,
  ): Promise<{ token: string; trustValue?: string }> {
    return this.guarded(input, () => this.checkSecondFactor(input));
  }

  // The end of step 2 and of the enrolment verify: the session, then 1 withAudit with the change,
  // then the end of the pending state and of the previous session. The session comes before the
  // change, so a refused session (401) writes no row. When the transaction fails, the new session
  // ends and the pending state stays open: the answer is the HttpException of the change, or 500.
  // trustGeneration: the trust generation of the account, read before the account row (R1-70).
  completeLogin(
    account: StaffAccount,
    input: {
      pending: PendingLogin;
      previousToken?: string;
      trustToken?: string;
      trustGeneration: string;
    } & StaffLoginContext,
    change: LoginChange,
  ): Promise<{ token: string; trustValue?: string }> {
    return this.guarded(input, () => this.complete(account, input, change));
  }

  // The log out of the session of the token. No session: nothing to do (not an error). Else the
  // audit event staff.logout commits first, and then the session ends. When the audit write
  // fails, the session stays and the answer is 500: a retry writes the event and ends the
  // session. When the end fails after the commit, the answer is 500 too, and a retry ends the
  // session (with 1 more staff.logout event). After the end, the trust of the device (trustToken:
  // the checked token of the trust cookie of the request) ends when it is a trust of the account
  // of the session (owner decision Q4 = b); an error there gives 1 log line and no 500.
  logout(input: { token: string; trustToken?: string } & StaffLoginContext): Promise<void> {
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
    input: { email: string; password: string; trustToken?: string } & StaffLoginContext,
  ): Promise<{ pendingToken: string; next: 'totp' | 'enrol' }> {
    const {
      db,
      hasher,
      sessions,
      pending,
      loginLimit,
      loginMetrics,
      loginTrust,
      secondFactorTries,
    } = this.runtime;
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
    const accountField = account === undefined ? {} : { accountId: account.id };
    // The trust of the device (R1-70): with a trust cookie, 1 check also for an e-mail with no
    // account (the subject and the dummy hash; the result is false), so the work is the same. An
    // error gives 500: the trust never opens a lock on an error.
    const trustAccount: TrustAccount =
      account === undefined
        ? { id: staffEmailSubject(input.email), passwordHash: hasher.dummyHash }
        : { id: account.id, passwordHash: account.passwordHash };
    const { trustToken } = input;
    const trusted = trustToken !== undefined && (await loginTrust.check(trustToken, trustAccount));
    // The try counts at the take, before the hash (planner decision P6). A trusted take is not
    // refused by the account lock only.
    const take = await loginLimit.take(subject, input.ip, { trusted });
    if (!take.allowed) {
      // The same hash work as an allowed try: the dummy hash.
      await hasher.verify(hasher.dummyHash, password);
      this.logger.info(
        {
          event: 'staff_login_refused',
          emailMasked: fields.emailMasked,
          ...accountField,
          requestId: input.requestId,
        },
        'staff login refused',
      );
      loginMetrics.refused();
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: take.retryAfterSeconds,
      });
    }
    if (take.passedAccountLock === true && account !== undefined) {
      this.logger.info(
        { event: 'staff_login_lock_trusted', accountId: account.id, requestId: input.requestId },
        'staff login lock trusted',
      );
      loginMetrics.trusted();
    }
    const failure = {
      objectType: STAFF_OBJECT_TYPE,
      objectId: account === undefined ? null : account.id,
    };
    const contextOf = (action: string, newValue: Record<string, unknown>): AuditContext =>
      account === undefined
        ? input.anonymousAuditOf({ action, ...failure, newValue })
        : input.auditOf(account, { action, ...failure, newValue });
    // The locks of the take are recorded 1 time.
    const record = { done: false };
    const recordLocks = async (): Promise<void> => {
      record.done = true;
      await this.recordLocks(take, {
        subject,
        emailMasked: fields.emailMasked,
        accountField,
        requestId: input.requestId,
        contextOf: (lock) => contextOf('staff.login_locked', { ...lock }),
      });
    };
    try {
      const verified =
        account === undefined
          ? await hasher.verify(hasher.dummyHash, password).then(() => false)
          : await hasher.verify(account.passwordHash, password);
      // A first password is a one-time password (design §16): after its end it is refused as a
      // wrong password, after the same hash work.
      const expired =
        verified && account !== undefined && firstPasswordExpired(account, this.runtime.now());
      // A vle_operator account never logs in to the admin group (design §5.1: the VLE requests are
      // in the candidate group). It is refused as a wrong password, after the same hash work.
      if (account === undefined || !verified || !canLogIn(account) || expired) {
        const reason = expired ? { reason: 'first_password_expired' } : {};
        this.logger.info(
          { event: 'staff_login_failed', ...accountField, ...fields, ...reason },
          'staff login failed',
        );
        // 1 audit event on both paths, so the work of an e-mail with no account is the same. The
        // value has only the masked e-mail, never the e-mail of a login with no account.
        await withAudit(
          db,
          contextOf('staff.login_failed', { emailMasked: fields.emailMasked, ...reason }),
          () => Promise.resolve(),
        );
        loginMetrics.failure('password');
        // The trusted-try limit (planner decision P7): the 5th wrong password with 1 trust in the
        // window ends that trust.
        if (trusted && account !== undefined) {
          await this.failTrust(trustToken, account.id, input.requestId);
        }
        await recordLocks();
        throw new UnauthorizedException();
      }
      await loginLimit.succeed(subject, input.ip);
      // The right password removed the delays and locks of the take: an error after this point
      // records none (item gate).
      record.done = true;
      // A locked second factor also refuses step 1, but only after the right password: a wrong
      // password gives 401 as for each other account, so the answer does not show the lock.
      const seconds = await secondFactorTries.lockedSeconds(subject);
      if (seconds > 0) {
        throw new CodedHttpException(429, 'too_many_requests', { retryAfterSeconds: seconds });
      }
      await this.rehash(account, password, input);
      const { token } = await pending.create(account.id, generation);
      return { pendingToken: token, next: account.totpEnabledAt === null ? 'enrol' : 'totp' };
    } catch (error) {
      // An error after the take: the new delays and locks of the take are still recorded (best
      // effort, planner decision P6), and the first error goes on.
      if (!record.done && !(error instanceof HttpException)) {
        await recordLocks().catch(() => undefined);
      }
      throw error;
    }
  }

  // The new delays and locks of a take: for each, 1 log line staff_login_locked (no IP address)
  // and 1 count of prb.login.locks, and 1 audit event staff.login_locked with { scope, seconds }
  // only for the first lock of the subject and the scope in the window (auditLockOnce, owner
  // review of 2026-12-16).
  async recordLocks(
    take: LimitTake,
    input: {
      subject: string;
      emailMasked?: string;
      accountField: { accountId?: string };
      requestId: string | null;
      contextOf: (lock: NewLock) => AuditContext;
    },
  ): Promise<void> {
    if (!take.allowed) return;
    for (const lock of take.locks) {
      this.logger.warn(
        {
          event: 'staff_login_locked',
          ...(input.emailMasked === undefined ? {} : { emailMasked: input.emailMasked }),
          ...input.accountField,
          scope: lock.scope,
          seconds: lock.seconds,
          requestId: input.requestId,
        },
        'staff login locked',
      );
      await auditLockOnce(this.runtime.loginLimit, input.subject, lock.scope, () =>
        withAudit(this.runtime.db, input.contextOf(lock), () => Promise.resolve()),
      );
      this.runtime.loginMetrics.lock(lock.scope);
    }
  }

  private async checkSecondFactor(
    input: {
      pending: PendingLogin;
      factor: SecondFactor;
      previousToken?: string;
      trustToken?: string;
    } & StaffLoginContext,
  ): Promise<{ token: string; trustValue?: string }> {
    const { db, pending, secondFactorTries, loginTrust } = this.runtime;
    await this.takeIp(input.ip);
    // The trust generation (R1-70, planner decision P5) is read before the account row: a
    // revocation after this read makes the new trust of this login refused.
    const trustGeneration = await loginTrust.generation(input.pending.record.accountId);
    const account = await findStaffById(db, input.pending.record.accountId);
    if (!canLogIn(account)) {
      await pending.end(input.pending.token);
      throw new UnauthorizedException();
    }
    const secretEnc = account.totpSecretEnc;
    if (account.totpEnabledAt === null || secretEnc === null) {
      throw new CodedHttpException(409, 'enrolment_required');
    }
    const subject = staffAccountSubject(account.id);
    enforce(await secondFactorTries.take(subject));
    if ('code' in input.factor) {
      if (!(await this.verifyTotp(account.id, secretEnc, input.factor.code))) {
        return this.refuseSecondFactor(account, input);
      }
      await secondFactorTries.succeed(subject);
      return this.complete(account, { ...input, trustGeneration }, { action: 'staff.login' });
    }
    const codeHash = recoveryCodeHash(
      this.runtime.recoveryKey,
      account.id,
      input.factor.recoveryCode,
    );
    if (!(await hasUnusedRecoveryCode(db, { accountId: account.id, codeHash }))) {
      return this.refuseSecondFactor(account, input);
    }
    await secondFactorTries.succeed(subject);
    // The session comes first: a refused session (401) uses no code. Then the use of the code and
    // its audit event are 1 transaction, which is also the login event. A refused use ends the new
    // session and keeps the pending state. So no code is used without a session, and no login
    // event exists without a login.
    const { now } = this.runtime;
    try {
      return await this.complete(
        account,
        { ...input, trustGeneration },
        {
          action: 'staff.recovery_code_used',
          newValue: { login: true, secondFactor: 'recovery_code' },
          write: async (trx) => {
            const used = await useRecoveryCode(trx, {
              accountId: account.id,
              codeHash,
              now: now(),
            });
            // Another request used the code after the check: the audit row rolls back.
            if (!used) throw new RecoveryCodeRefused();
          },
        },
      );
    } catch (error) {
      if (error instanceof RecoveryCodeRefused) return this.refuseSecondFactor(account, input);
      throw error;
    }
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
    this.runtime.loginMetrics.failure('second_factor');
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
  // later than the last accepted step (each code 1 time). The caller takes and counts the try.
  async verifyTotp(accountId: string, secretEnc: string, code: string): Promise<boolean> {
    const { config, now, totpSteps } = this.runtime;
    const secret = decryptTotpSecret(config.totpKey, secretEnc, accountId);
    const step = matchTotpStep(secret, code, now().getTime());
    if (step === undefined) return false;
    return totpSteps.accept(accountId, step);
  }

  // (1) The new session with the generation of step 1: 401 and no row when a change of the
  // account ended its sessions after step 1. (2) 1 withAudit with the login event and the write of
  // the change. When it fails, the new session ends and the pending state stays open. (3) After the
  // commit, the end of the pending state and of the previous session (best effort: an error gives
  // 1 log line staff_login_cleanup_failed). The new session has a recent second factor (R1-105).
  private async complete(
    account: StaffAccount,
    input: {
      pending: PendingLogin;
      previousToken?: string;
      trustToken?: string;
      trustGeneration: string;
    } & StaffLoginContext,
    change: LoginChange,
  ): Promise<{ token: string; trustValue?: string }> {
    const { db, sessions, pending } = this.runtime;
    const created = await sessions.create(account.id, input.pending.record.generation);
    if (created === undefined) return this.refuseSession(account, input);
    const context = input.auditOf(account, {
      action: change.action,
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
      ...(change.newValue === undefined ? {} : { newValue: change.newValue }),
    });
    try {
      await withAudit(db, context, async (trx) => {
        if (change.write !== undefined) await change.write(trx);
      });
    } catch (error) {
      await sessions.end(created.token);
      throw error;
    }
    await this.markFactor(created.token, account.id, input.requestId);
    // The login is in the database and the code is used: an error of the clean-up gives 1 log line,
    // and the answer still gives the new session.
    try {
      await pending.end(input.pending.token);
      // A session cookie of the request is never used again (ASVS 3.3).
      if (input.previousToken !== undefined) await sessions.end(input.previousToken);
    } catch (error) {
      this.logger.error(
        {
          event: 'staff_login_cleanup_failed',
          ...errorFields(error),
          accountId: account.id,
          requestId: input.requestId,
        },
        'staff login clean-up failed',
      );
    }
    const trustValue = await this.issueTrust(account, input);
    this.logger.info(
      {
        event: 'staff_login_succeeded',
        accountId: account.id,
        ip: input.ip,
        requestId: input.requestId,
      },
      'staff login',
    );
    return { token: created.token, ...(trustValue === undefined ? {} : { trustValue }) };
  }

  // The second factor of the login is recent for the new session (R1-105). An error gives 1 log
  // line and the login still succeeds: the session then has no mark, so an action that needs a
  // recent second factor asks for a new code.
  private async markFactor(
    token: string,
    accountId: string,
    requestId: string | null,
  ): Promise<void> {
    try {
      await this.runtime.recentFactor.mark(token);
    } catch (error) {
      this.logger.error(
        { event: 'staff_recent_factor_failed', ...errorFields(error), accountId, requestId },
        'staff recent factor failed',
      );
    }
  }

  // 1 wrong password with a valid trust. The trust ends at the maxFailures-th call in the window.
  private async failTrust(
    token: string,
    accountId: string,
    requestId: string | null,
  ): Promise<void> {
    if (await this.runtime.loginTrust.fail(token, accountId)) {
      this.logger.info(
        { event: 'staff_login_trust_revoked', accountId, by: 'trusted_failures', requestId },
        'staff login trust revoked',
      );
    }
  }

  // A new trust of the device after the session exists (R1-70). It replaces the trust of the
  // cookie of the request when that trust is of the same account. undefined: no trust cookie (a
  // revocation came after the read of the generation, or an error: 1 log line, and the login
  // still succeeds).
  private async issueTrust(
    account: StaffAccount,
    input: { trustToken?: string; trustGeneration: string; requestId: string | null },
  ): Promise<string | undefined> {
    try {
      const made = await this.runtime.loginTrust.create({
        account: { id: account.id, passwordHash: account.passwordHash },
        generation: input.trustGeneration,
        ...(input.trustToken === undefined ? {} : { replaces: input.trustToken }),
      });
      return made?.value;
    } catch (error) {
      this.logger.error(
        {
          event: 'staff_login_trust_error',
          ...errorFields(error),
          accountId: account.id,
          requestId: input.requestId,
        },
        'staff login trust error',
      );
      return undefined;
    }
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

  private async end(
    input: { token: string; trustToken?: string } & StaffLoginContext,
  ): Promise<void> {
    const { db, sessions } = this.runtime;
    const record = await sessions.use(input.token, { touch: false });
    if (record === undefined) return;
    const account = await findStaffById(db, record.accountId);
    if (account === undefined) {
      await sessions.end(input.token);
      await this.revokeTrust(input.trustToken, record.accountId, input.requestId);
      return;
    }
    const context = input.auditOf(account, {
      action: 'staff.logout',
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
    });
    await withAudit(db, context, () => Promise.resolve());
    await sessions.end(input.token);
    await this.revokeTrust(input.trustToken, account.id, input.requestId);
    this.logger.info(
      { event: 'staff_logout', accountId: account.id, ip: input.ip, requestId: input.requestId },
      'staff logout',
    );
  }

  // The end of the trust of the device at the log out, after the session ended. No token: nothing
  // to do. An error of Redis gives 1 log line and does not stop the log out.
  private async revokeTrust(
    trustToken: string | undefined,
    accountId: string,
    requestId: string | null,
  ): Promise<void> {
    if (trustToken === undefined) return;
    try {
      if (await this.runtime.loginTrust.revoke(trustToken, accountId)) {
        this.logger.info(
          { event: 'staff_login_trust_revoked', accountId, by: 'logout', requestId },
          'staff login trust revoked',
        );
      }
    } catch (error) {
      this.logger.error(
        {
          event: 'staff_login_trust_error',
          ...errorFields(error),
          accountId,
          by: 'logout',
          requestId,
        },
        'staff login trust error',
      );
    }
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
