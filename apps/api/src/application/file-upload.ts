// The parts that the uploads of the draft (R1-15) and of the edit window (R1-85) share: the issue
// of a link, the check of the stored object, the refusals and the error path. The services keep
// their own checks of the state (the draft row, or the application row).
import { HttpException, InternalServerErrorException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { UploadSlot } from '@prb/application';
import { errorFields, withAudit } from '@prb/audit';
import { ConfigError } from '@prb/config';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import {
  FileStorageError,
  checkDeclared,
  checkStoredBytes,
  newObjectKey,
  newUploadId,
  type FileCheck,
  type FileStore,
  type SlotLimits,
} from '@prb/files';
import { CodedHttpException, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { sessionOf } from '../account/request.js';
import { auditContextOf } from '../audit/request-audit.js';
import { applicationSubmitted, isDraftLocked, type Drive } from './application-draft.service.js';
import {
  DriveUnavailableError,
  type DriveDb,
  type DriveTrx,
} from './drive-connections.provider.js';
import type { LinkBody } from './file-body.js';
import type { FileStoreHolder } from './file-store.provider.js';
import {
  countLinksSince,
  insertPendingFile,
  lockCandidateFiles,
  type FileRow,
} from './file.store.js';

/** The object type of the audit events of a file. */
export const FILE_OBJECT_TYPE = 'application_file';

// The time of the limit of the link requests (Q12).
const LINK_WINDOW_MS = 3_600_000;

// The Retry-After of a store or a drive database that does not answer.
export const RETRY_SECONDS = 30;

// The partial unique index of the checked file of a slot (migration 0008).
const CHECKED_SLOT_INDEX = 'application_file_checked_slot_key';

/** The answer of a link request (UL). */
export interface UploadLink {
  uploadId: string;
  slot: string;
  method: 'PUT';
  url: string;
  headers: { 'Content-Type': string; 'Content-Length': string; 'x-amz-checksum-sha256': string };
  expiresAt: string;
}

/** The values of a refusal of a file. */
export type FileParams = Readonly<Record<string, string | number | readonly string[]>>;

/** Another request changed the row or the draft in the transaction: no row changed. The error
 *  rolls back the audit event too. */
export class RowMoved extends Error {
  override readonly name = 'RowMoved';
}

/** A second checked row of the slot: the unique index refused it (23505). */
export function isCheckedSlotConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  return code === '23505' && constraint === CHECKED_SLOT_INDEX;
}

/** 422 file_invalid with the code and the params. */
export function fileInvalid(code: string, params: FileParams = {}): CodedHttpException {
  return new CodedHttpException(422, 'file_invalid', { file: { code, params } });
}

/** The check of the stored object (planner decision P6): the object, its size, then its bytes.
 *  undefined: the key has no object (the row stays pending). */
export async function checkObject(
  store: FileStore,
  row: Pick<FileRow, 'objectKey' | 'contentType' | 'sizeBytes' | 'sha256'>,
  slot: { limits: SlotLimits },
): Promise<FileCheck | undefined> {
  const size = await store.sizeOf(row.objectKey);
  if (size === undefined) return undefined;
  if (size !== row.sizeBytes) {
    return {
      ok: false,
      code: 'size_mismatch',
      params: { sizeBytes: size, expectedBytes: row.sizeBytes },
    };
  }
  // At most sizeBytes + 1 bytes: a larger object fails the checksum.
  const bytes = await store.read(row.objectKey, row.sizeBytes);
  if (bytes === undefined) return undefined;
  const sha256 = createHash('sha256').update(bytes).digest('base64');
  return checkStoredBytes(
    slot.limits,
    { contentType: row.contentType, sha256: row.sha256 },
    bytes,
    sha256,
  );
}

// The seconds until the oldest link of the hour is 1 hour old (at least 1).
export function retryAfterOf(oldest: Date | null, now: Date): number {
  if (oldest === null) return LINK_WINDOW_MS / 1000;
  return Math.max(1, Math.ceil((oldest.getTime() + LINK_WINDOW_MS - now.getTime()) / 1000));
}

/** The limit of the uploads of 1 hour: 429 too_many_uploads with the waiting time. */
export async function requireUploadLeft(
  db: DriveDb | DriveTrx,
  accountId: string,
  perHour: number,
  now: Date,
): Promise<void> {
  const recent = await countLinksSince(db, accountId, new Date(now.getTime() - LINK_WINDOW_MS));
  if (recent.count >= perHour) {
    // In a transaction, the error rolls back the audit event too.
    throw new CodedHttpException(429, 'too_many_uploads', {
      retryAfterSeconds: retryAfterOf(recent.oldest, now),
    });
  }
}

/**
 * A signed PUT link for 1 key that the server chooses, and its pending row. First the declared
 * type and size (422 file_invalid). Then 1 transaction with the audit event: the lock of the files
 * of the candidate, the check of the caller (`check`: it locks the row of the draft or of the
 * application), the count of the links of the last hour (429 too_many_uploads), the row. The link
 * is given only after the commit.
 */
export async function issueUploadLink(input: {
  req: Request;
  logger: Logger;
  files: FileStoreHolder;
  db: DriveDb;
  accountId: string;
  /** The drive at the version of the draft or of the application. */
  drive: Drive;
  slot: UploadSlot;
  declared: LinkBody;
  now: Date;
  /** The fields of the edit in the audit event and in the log line (R1-85). */
  extra?: { editNo: number };
  check: (trx: DriveTrx) => Promise<void>;
}): Promise<UploadLink> {
  const { req, db, accountId, drive, slot, now, extra = {} } = input;
  const { contentType, sizeBytes, sha256 } = input.declared;
  const declared = checkDeclared(slot.limits, input.declared);
  if (!declared.ok) throw fileInvalid(declared.code, declared.params);
  const { store, config } = input.files.get();
  const uploadId = newUploadId();
  const objectKey = newObjectKey(drive.code);
  // No call to the store: the link is signed here.
  const signed = await store.presignPut({ key: objectKey, contentType, sizeBytes, sha256 });
  const audit = auditContextOf(req, {
    action: 'application.file_link_issued',
    objectType: FILE_OBJECT_TYPE,
    objectId: accountId,
    newValue: { slot: slot.slot, uploadId, contentType, sizeBytes, ...extra },
  });
  await withAudit(
    db,
    audit,
    async (trx) => {
      // 1 link request of a candidate at a time: the count and the insert see each other.
      await lockCandidateFiles(trx, accountId);
      await input.check(trx);
      await requireUploadLeft(trx, accountId, config.uploadLinksPerHour, now);
      await insertPendingFile(trx, {
        candidateId: accountId,
        uploadId,
        slot: slot.slot,
        objectKey,
        contentType,
        sizeBytes,
        sha256,
        configVersion: drive.version,
        now,
      });
    },
    { isolationLevel: 'read committed' },
  );
  input.logger.info(
    {
      event: 'file_link_issued',
      accountId,
      driveCode: drive.code,
      slot: slot.slot,
      uploadId,
      ...extra,
      requestId: requestIdOf(req),
    },
    'file link issued',
  );
  return {
    uploadId,
    slot: slot.slot,
    method: 'PUT',
    url: signed.url,
    headers: signed.headers,
    expiresAt: signed.expiresAt.toISOString(),
  };
}

/**
 * The common error path: an HttpException goes to the caller. A store or settings error gives 503
 * storage_unavailable, a drive database that does not answer 503 drive_unavailable, each other
 * error 500; each with 1 log line (the name and the code of the error, never its message).
 */
export async function guardFiles<T>(
  logger: Logger,
  req: Request,
  driveCode: string,
  run: () => Promise<T>,
): Promise<T> {
  // The account ID of the session, for the log line. No session gives 401.
  const accountId = sessionOf(req).record.accountId;
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (isDraftLocked(error)) throw applicationSubmitted();
    const fields = {
      accountId,
      driveCode: DRIVE_CODE_PATTERN.test(driveCode) ? driveCode : null,
      ...errorFields(error),
      requestId: requestIdOf(req),
    };
    if (error instanceof FileStorageError || error instanceof ConfigError) {
      // A bad setting: the names of the settings, never a value (P8).
      const settings = error instanceof ConfigError ? { settings: [...error.variables] } : {};
      logger.warn(
        { event: 'file_storage_unavailable', ...fields, ...settings },
        'file storage unavailable',
      );
      throw new CodedHttpException(503, 'storage_unavailable', {
        retryAfterSeconds: RETRY_SECONDS,
      });
    }
    if (error instanceof DriveUnavailableError) {
      logger.warn(
        { event: 'application_file_unavailable', ...fields },
        'application file: drive database unavailable',
      );
      throw new CodedHttpException(503, 'drive_unavailable', { retryAfterSeconds: RETRY_SECONDS });
    }
    logger.error({ event: 'application_file_failed', ...fields }, 'application file failed');
    throw new InternalServerErrorException();
  }
}
