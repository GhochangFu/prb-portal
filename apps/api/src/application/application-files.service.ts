// The files of the draft of the account of the session (R1-15): the photo, the signature and the
// documents that the saved answers require. The draft and its drive come from contextOf of the
// draft service (planner decision P7); the limits come from the drive at the version of the draft
// (facts.uploads and rules.documents). The store and its settings come from the file store holder
// (P8). The time comes only from the service clock; the signing clock of the links is in the
// store (L2).
//
// The upload link. The order of the checks: the body (400), the drive (404 drive_not_found), the
// draft (404 draft_not_found), the profile values (409 profile_incomplete), the slot (404
// slot_not_found; 409 document_not_needed), the window (409 drive_not_open), the declared type
// and size (422 file_invalid). The link is signed before the transaction (no call to the store).
// Then 1 transaction with the audit event: the lock of the files of the candidate, the count of
// the links of the last hour (429 too_many_uploads; the count uses the rows of application_file,
// not Redis), the pending row.
//
// The log lines (planner decision P18): file_link_issued, file_storage_unavailable (a store or
// settings error: 503 storage_unavailable), application_file_unavailable (the drive database does
// not answer: 503 drive_unavailable), application_file_failed (another error that is not an
// HttpException: 500). No line has a key, a link, a checksum or the message of an error.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { effectiveValues, parseSlot, uploadSlotsOf, type UploadSlot } from '@prb/application';
import { errorFields, withAudit } from '@prb/audit';
import { ConfigError } from '@prb/config';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { FileStorageError, checkDeclared, newObjectKey, newUploadId } from '@prb/files';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import { ApplicationDraftService, type DraftContext } from './application-draft.service.js';
import { DriveUnavailableError } from './drive-connections.provider.js';
import { parseLinkBody } from './file-body.js';
import { FileStoreHolder } from './file-store.provider.js';
import { countLinksSince, insertPendingFile, lockCandidateFiles } from './file.store.js';
import { FILE_STORE } from './tokens.js';

const OBJECT_TYPE = 'application_file';

// The time of the limit of the link requests (Q12).
const LINK_WINDOW_MS = 3_600_000;

// The Retry-After of a store or a drive database that does not answer.
const RETRY_SECONDS = 30;

/** The answer of a link request (UL). */
export interface UploadLink {
  uploadId: string;
  slot: string;
  method: 'PUT';
  url: string;
  headers: { 'Content-Type': string; 'Content-Length': string; 'x-amz-checksum-sha256': string };
  expiresAt: string;
}

// The slot of a draft: 404 slot_not_found when it is not the form of a slot or its document is
// not in the configuration of the draft; 409 document_not_needed when the saved answers do not
// require the document.
function slotOf(context: DraftContext, slot: string): UploadSlot {
  const parsed = parseSlot(slot);
  const { rules, facts } = context.drive;
  if (parsed === null) throw new CodedHttpException(404, 'slot_not_found');
  if (typeof parsed === 'object') {
    if (!rules.documents.some((document) => document.id === parsed.documentId)) {
      throw new CodedHttpException(404, 'slot_not_found');
    }
  }
  const { effective } = effectiveValues(rules, context.row.fieldValues, context.profile);
  const found = uploadSlotsOf(facts, rules, effective).find((entry) => entry.slot === slot);
  if (found === undefined) throw new CodedHttpException(409, 'document_not_needed');
  return found;
}

// The seconds until the oldest link of the hour is 1 hour old (at least 1).
function retryAfterOf(oldest: Date | null, now: Date): number {
  if (oldest === null) return LINK_WINDOW_MS / 1000;
  return Math.max(1, Math.ceil((oldest.getTime() + LINK_WINDOW_MS - now.getTime()) / 1000));
}

@Injectable()
export class ApplicationFilesService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(FILE_STORE) private readonly files: FileStoreHolder,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** POST files: a signed PUT link for 1 key that the server chooses, and a pending row. */
  issueLink(req: Request, driveCode: string, body: unknown): Promise<UploadLink> {
    const parsed = parseLinkBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.guarded(req, driveCode, async () => {
      const context = await this.drafts.contextOf(req, driveCode);
      const slot = slotOf(context, parsed.slot);
      if (context.window !== 'open') throw new CodedHttpException(409, 'drive_not_open');
      const check = checkDeclared(slot.limits, parsed);
      if (!check.ok) {
        throw new CodedHttpException(422, 'file_invalid', {
          file: { code: check.code, params: check.params },
        });
      }
      const { store, config } = this.files.get();
      const { account, drive } = context;
      const uploadId = newUploadId();
      const objectKey = newObjectKey(drive.code);
      const { contentType, sizeBytes, sha256 } = parsed;
      // No call to the store: the link is signed here.
      const signed = await store.presignPut({ key: objectKey, contentType, sizeBytes, sha256 });
      const now = this.runtime.now();
      const audit = auditContextOf(req, {
        action: 'application.file_link_issued',
        objectType: OBJECT_TYPE,
        objectId: account.id,
        newValue: { slot: slot.slot, uploadId, contentType, sizeBytes },
      });
      await withAudit(
        context.db,
        audit,
        async (trx) => {
          // 1 link request of a candidate at a time: the count and the insert see each other.
          await lockCandidateFiles(trx, account.id);
          const since = new Date(now.getTime() - LINK_WINDOW_MS);
          const recent = await countLinksSince(trx, account.id, since);
          if (recent.count >= config.uploadLinksPerHour) {
            // The error rolls back the audit event too.
            throw new CodedHttpException(429, 'too_many_uploads', {
              retryAfterSeconds: retryAfterOf(recent.oldest, now),
            });
          }
          await insertPendingFile(trx, {
            candidateId: account.id,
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
      this.logger.info(
        {
          event: 'file_link_issued',
          accountId: account.id,
          driveCode: drive.code,
          slot: slot.slot,
          uploadId,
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
    });
  }

  // The common error path: an HttpException goes to the caller. A store or settings error gives
  // 503 storage_unavailable, a drive database that does not answer 503 drive_unavailable, each
  // other error 500; each with 1 log line (the name and the code of the error, never its message).
  private async guarded<T>(req: Request, driveCode: string, run: () => Promise<T>): Promise<T> {
    // The account ID of the session, for the log line. No session gives 401.
    const accountId = sessionOf(req).record.accountId;
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const fields = {
        accountId,
        driveCode: DRIVE_CODE_PATTERN.test(driveCode) ? driveCode : null,
        ...errorFields(error),
        requestId: requestIdOf(req),
      };
      if (error instanceof FileStorageError || error instanceof ConfigError) {
        // A bad setting: the names of the settings, never a value (P8).
        const settings = error instanceof ConfigError ? { settings: [...error.variables] } : {};
        this.logger.warn(
          { event: 'file_storage_unavailable', ...fields, ...settings },
          'file storage unavailable',
        );
        throw new CodedHttpException(503, 'storage_unavailable', {
          retryAfterSeconds: RETRY_SECONDS,
        });
      }
      if (error instanceof DriveUnavailableError) {
        this.logger.warn(
          { event: 'application_file_unavailable', ...fields },
          'application file: drive database unavailable',
        );
        throw new CodedHttpException(503, 'drive_unavailable', {
          retryAfterSeconds: RETRY_SECONDS,
        });
      }
      this.logger.error({ event: 'application_file_failed', ...fields }, 'application file failed');
      throw new InternalServerErrorException();
    }
  }
}
