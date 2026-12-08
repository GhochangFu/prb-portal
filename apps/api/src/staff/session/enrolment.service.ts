// The enrolment of the authenticator app of a staff account (R1-07, design 10 and 16), between
// step 1 of the login and the first session. The start makes a new TOTP secret, stores it
// encrypted (1 audit event staff.totp_enrol_started) and shows it 1 time. The verify of the first
// code makes the session as step 2 of the login (1 audit event staff.login), then makes the 2FA
// active and stores the hashes of 10 new recovery codes (1 audit event staff.totp_enrolled). When
// the session is refused or a write fails, the 2FA stays off. The recovery codes are shown 1 time.
// The secret and the codes are in no log line and in no audit value.
import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER } from '@prb/http';
import {
  STAFF_OBJECT_TYPE,
  decryptTotpSecret,
  enableTotp,
  encryptTotpSecret,
  findStaffById,
  insertRecoveryCodes,
  matchTotpStep,
  newRecoveryCodes,
  newTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  recoveryCodeHash,
  setTotpSecret,
  type StaffAccount,
} from '@prb/staff';
import type { Logger } from 'pino';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import { staffAccountSubject } from './attempts.store.js';
import {
  StaffLoginService,
  type PendingLogin,
  type StaffLoginContext,
} from './staff-login.service.js';

// The 2FA of the account became active after the read: the audit row rolls back.
class AlreadyEnrolled extends Error {
  override readonly name = 'AlreadyEnrolled';
}

function alreadyEnrolled(): CodedHttpException {
  return new CodedHttpException(409, 'already_enrolled');
}

@Injectable()
export class EnrolmentService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(StaffLoginService) private readonly logins: StaffLoginService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // Throws 401 (no account or not active), 409 already_enrolled, 409 enrolment_started, 500.
  start(
    input: { pending: PendingLogin } & StaffLoginContext,
  ): Promise<{ secret: string; otpauthUri: string }> {
    return this.guarded(input, () => this.startEnrolment(input));
  }

  // Throws 401, 401 second_factor_invalid, 409 already_enrolled, 409 enrolment_required, 429,
  // 500.
  verify(
    input: { pending: PendingLogin; code: string; previousToken?: string } & StaffLoginContext,
  ): Promise<{ token: string; recoveryCodes: string[] }> {
    return this.guarded(input, () => this.verifyEnrolment(input));
  }

  // An HttpException goes to the caller. Any other error gives 1 log line (the name and the code
  // of the error) and 500: its message never goes to the error filter.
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

  // The active account of the pending state. Else the pending state ends and the answer is 401.
  private async accountOf(pending: PendingLogin): Promise<StaffAccount> {
    const account = await findStaffById(this.runtime.db, pending.record.accountId);
    if (account?.status !== 'active') {
      await this.runtime.pending.end(pending.token);
      throw new UnauthorizedException();
    }
    return account;
  }

  private async startEnrolment(
    input: { pending: PendingLogin } & StaffLoginContext,
  ): Promise<{ secret: string; otpauthUri: string }> {
    const { config, db, now, pending } = this.runtime;
    const account = await this.accountOf(input.pending);
    if (account.totpEnabledAt !== null) throw alreadyEnrolled();
    // 1 start for each pending state: a second start would show a second secret.
    if (!(await pending.markEnrolStarted(input.pending.token))) {
      throw new CodedHttpException(409, 'enrolment_started');
    }
    const secret = newTotpSecret();
    const context = input.auditOf(account, {
      action: 'staff.totp_enrol_started',
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
    });
    try {
      await withAudit(db, context, async (trx) => {
        const changed = await setTotpSecret(trx, {
          id: account.id,
          totpSecretEnc: encryptTotpSecret(config.totpKey, secret),
          now: now(),
        });
        if (!changed) throw new AlreadyEnrolled();
      });
    } catch (error) {
      if (error instanceof AlreadyEnrolled) throw alreadyEnrolled();
      throw error;
    }
    return { secret, otpauthUri: otpauthUri(account.email, secret) };
  }

  private async verifyEnrolment(
    input: { pending: PendingLogin; code: string; previousToken?: string } & StaffLoginContext,
  ): Promise<{ token: string; recoveryCodes: string[] }> {
    const { config, db, now, pending, secondFactorTries, ipLimit, totpSteps, recoveryKey } =
      this.runtime;
    const ipTake = await ipLimit.take(input.ip);
    if (!ipTake.allowed) {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: ipTake.retryAfterSeconds,
      });
    }
    const account = await this.accountOf(input.pending);
    if (account.totpEnabledAt !== null) throw alreadyEnrolled();
    const secretEnc = account.totpSecretEnc;
    if (!input.pending.record.enrolStarted || secretEnc === null) {
      throw new CodedHttpException(409, 'enrolment_required');
    }
    const subject = staffAccountSubject(account.id);
    const take = await secondFactorTries.take(subject);
    if (!take.allowed) {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: take.retryAfterSeconds,
      });
    }
    const step = matchTotpStep(
      decryptTotpSecret(config.totpKey, secretEnc),
      input.code,
      now().getTime(),
    );
    const valid = step !== undefined && (await totpSteps.accept(account.id, step));
    if (!valid) {
      const { locked } = await secondFactorTries.fail(subject);
      const fields = { accountId: account.id, ip: input.ip, requestId: input.requestId };
      this.logger.info(
        { event: 'staff_second_factor_failed', ...fields },
        'staff second factor failed',
      );
      if (locked) {
        this.logger.warn(
          { event: 'staff_second_factor_locked', ...fields },
          'staff second factor locked',
        );
        await pending.end(input.pending.token);
      }
      throw new CodedHttpException(401, 'second_factor_invalid');
    }
    await secondFactorTries.succeed(subject);
    const recoveryCodes = newRecoveryCodes();
    const hashes = recoveryCodes.map((code) => {
      const normal = normalizeRecoveryCode(code);
      if (normal === undefined) throw new Error('recovery_code_form');
      return recoveryCodeHash(recoveryKey, account.id, normal);
    });
    const context = input.auditOf(account, {
      action: 'staff.totp_enrolled',
      objectType: STAFF_OBJECT_TYPE,
      objectId: account.id,
    });
    // The session and the audit event staff.login come first: a refused session (401) or a
    // failed write ends the login before the 2FA is active, so no recovery code is lost. When the
    // write of the enrolment fails, the new session ends.
    const { token } = await this.logins.completeLogin(account, input, async () => {
      try {
        await withAudit(db, context, async (trx) => {
          const at = now();
          const enabled = await enableTotp(trx, {
            id: account.id,
            expectedSecretEnc: secretEnc,
            now: at,
          });
          // A second verify or a new start came first: no row changes.
          if (!enabled) throw new AlreadyEnrolled();
          await insertRecoveryCodes(trx, { accountId: account.id, hashes, now: at });
        });
      } catch (error) {
        if (error instanceof AlreadyEnrolled) throw alreadyEnrolled();
        throw error;
      }
    });
    return { token, recoveryCodes };
  }
}
