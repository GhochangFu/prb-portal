// The change of the name and the date of birth of an account (R1-152, owner decision after the
// demonstration of 2026-12-29): possible until the first submitted application, in any drive. The
// drive databases are the source of truth: the central summary is a copy that can be late.
//
// withOpenIdentity holds the account key in each ready drive while the central write runs, so no
// submit of the account can pass between the check and the write. It fails closed: a ready drive
// that does not answer in time gives 503 drive_unavailable.
import { AccountRuleError, checkDateOfBirth, normalizeName, type Identity } from '@prb/accounts';
import { CodedHttpException } from '@prb/http';
import type { FieldError } from '@prb/profile';
import { sql } from 'kysely';
import { hasSubmittedApplication, lockAccountInDrive } from '../application/account-lock.js';
import {
  DriveNotFoundError,
  DriveNotReadyError,
  DriveUnavailableError,
  type DriveConnectionsHolder,
  type DriveTrx,
} from '../application/drive-connections.provider.js';

/** The seconds of the header Retry-After, as for the drafts. */
const DRIVE_RETRY_SECONDS = 30;
/** The longest wait for the account key, and the longest time of a statement, in a drive. */
const DRIVE_TIMEOUT = '5s';
/** lock_not_available, query_canceled (the statement timeout). */
const TIMEOUT_CODES = new Set<unknown>(['55P03', '57014']);

/** The error of 1 value, or its stored form. The rules are those of the sign-up. */
function checked(
  path: keyof Identity,
  value: string | undefined,
  code: FieldError['code'],
  rule: (value: string) => string,
  fields: FieldError[],
): string | undefined {
  if (value === undefined) return undefined;
  if (value.trim() === '') {
    fields.push({ path, code: 'required' });
    return undefined;
  }
  try {
    return rule(value);
  } catch (error) {
    if (!(error instanceof AccountRuleError)) throw error;
    fields.push({ path, code });
    return undefined;
  }
}

/** The name and the date of birth of a body. A key that is absent stays absent: no change. */
export function checkIdentity(
  input: { name?: string | undefined; dateOfBirth?: string | undefined },
  now: Date,
): { values: Partial<Identity>; fields: FieldError[] } {
  const fields: FieldError[] = [];
  const name = checked('name', input.name, 'name_invalid', normalizeName, fields);
  const dateOfBirth = checked(
    'dateOfBirth',
    input.dateOfBirth,
    'date_of_birth_invalid',
    (value) => checkDateOfBirth(value, now),
    fields,
  );
  return {
    values: {
      ...(name === undefined ? {} : { name }),
      ...(dateOfBirth === undefined ? {} : { dateOfBirth }),
    },
    fields,
  };
}

function isDriveFailure(error: unknown): boolean {
  if (
    error instanceof DriveUnavailableError ||
    error instanceof DriveNotReadyError ||
    error instanceof DriveNotFoundError
  ) {
    return true;
  }
  if (typeof error !== 'object' || error === null) return false;
  return TIMEOUT_CODES.has((error as { code?: unknown }).code);
}

/**
 * Runs `write` (the central transaction) while the account key is held in each drive of `codes`
 * and no drive has a submitted application of the account. Throws CodedHttpException: 409
 * identity_locked, 503 drive_unavailable. An error of `write` goes to the caller as it is.
 */
export async function withOpenIdentity<T>(
  drives: DriveConnectionsHolder,
  codes: readonly string[],
  accountId: string,
  write: () => Promise<T>,
): Promise<T> {
  const open: DriveTrx[] = [];
  let outcome: { value: T } | { error: unknown } | undefined;

  const enter = async (index: number): Promise<void> => {
    const code = codes[index];
    if (code === undefined) {
      // A connection that ended lost its key: each drive must still answer.
      for (const trx of open) await sql`select 1`.execute(trx);
      try {
        outcome = { value: await write() };
      } catch (error) {
        outcome = { error };
      }
      return;
    }
    const db = await drives.get(code);
    await db
      .transaction()
      .setIsolationLevel('read committed')
      .execute(async (trx) => {
        await sql`select set_config('lock_timeout', ${DRIVE_TIMEOUT}, true),
          set_config('statement_timeout', ${DRIVE_TIMEOUT}, true)`.execute(trx);
        await lockAccountInDrive(trx, accountId);
        if (await hasSubmittedApplication(trx, accountId)) {
          throw new CodedHttpException(409, 'identity_locked');
        }
        open.push(trx);
        await enter(index + 1);
      });
  };

  try {
    await enter(0);
  } catch (error) {
    // After the write, an error is only the end of a drive transaction that wrote nothing: the
    // result of the write stands.
    if (outcome === undefined) {
      if (!isDriveFailure(error)) throw error;
      throw new CodedHttpException(503, 'drive_unavailable', {
        retryAfterSeconds: DRIVE_RETRY_SECONDS,
      });
    }
  }
  if (outcome === undefined) throw new Error('the write did not run');
  if ('error' in outcome) throw outcome.error;
  return outcome.value;
}
