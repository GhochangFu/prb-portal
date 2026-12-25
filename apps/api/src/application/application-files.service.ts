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
// and size (422 file_invalid). The link is signed before the transaction (no call to the store);
// it is given only after the commit. Then 1 transaction with the audit event: the lock of the
// files of the candidate, the lock of the draft row (409 application_submitted), the count of
// the links of the last hour (429 too_many_uploads; the count uses the rows of application_file,
// not Redis), the pending row.
//
// The confirm. The order of the checks: the body (400), the drive and the draft (contextOf), the
// upload ID (404 upload_not_found: not the form of an ID, or no row of the account in the drive
// database), the window (409 drive_not_open), the time limit after the link (409 upload_expired).
// Then the state of the row: checked or replaced gives the current view (no write); refused gives
// 422 with the stored code (no write); pending checks the draft version (409 draft_changed) and
// then the stored object (planner decision P6). A missing object gives 422 file_missing and the
// row stays pending (the candidate can upload again). A refusal writes the state refused and the
// audit event in 1 transaction. An accepted file adds 1 to the draft version, replaces the checked
// file of the slot and records the row in 1 transaction with the audit event. After the commit, a
// photo or a signature gets the print job (a failed add does not change the answer).
//
// The read link. The order of the checks: the session (401), the drive and the draft (contextOf),
// the slot (404 slot_not_found), a slot that the saved answers require (else 404 file_not_found),
// a checked file of the account for the slot (else 404 file_not_found), the signed GET link (a
// document is a download). No window check; no write, no audit event and no log line.
//
// The lock after the final submit (R1-16 lead decision L7): a link and a confirm of a submitted
// draft give 409 application_submitted after the draft check. The read link stays open. A confirm
// that read the draft before a submit at the same time also gives 409 application_submitted: an
// accept reads the draft again when its transaction changed no row, and a refusal locks the draft
// row in its transaction (review fix 1).
//
// The log lines (planner decision P18): file_link_issued, file_checked (result added or
// unchanged), file_refused (code), print_job_not_queued, file_storage_unavailable (a store or
// settings error: 503 storage_unavailable), application_file_unavailable (the drive database does
// not answer: 503 drive_unavailable), application_file_failed (another error that is not an
// HttpException: 500). No line has a key, a link, a checksum or the message of an error.
//
// The issue of a link, the check of the object and the error path are in file-upload.ts: the
// uploads of the edit window (R1-85, application-edit-files.service.ts) use them too.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  effectiveValues,
  parseSlot,
  uploadSlotsOf,
  type DraftView,
  type UploadSlot,
} from '@prb/application';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { auditContextOf } from '../audit/request-audit.js';
import {
  ApplicationDraftService,
  applicationSubmitted,
  type DraftContext,
} from './application-draft.service.js';
import { bumpDraftVersion, lockDraft, readDraft } from './draft.store.js';
import { UPLOAD_ID_PATTERN, parseConfirmBody, parseLinkBody } from './file-body.js';
import { FileStoreHolder } from './file-store.provider.js';
import {
  FILE_OBJECT_TYPE,
  RowMoved,
  checkObject,
  fileInvalid,
  guardFiles,
  isCheckedSlotConflict,
  issueUploadLink,
  type FileParams,
  type UploadLink,
} from './file-upload.js';
import {
  markFileChecked,
  readCheckedFiles,
  readFileByUploadId,
  refuseFile,
  replaceCheckedFile,
  type FileRow,
} from './file.store.js';
import { PrintQueueHolder } from './print-queue.provider.js';
import { FILE_STORE, PRINT_QUEUE } from './tokens.js';

/** The answer of a read link request. */
export interface ReadLink {
  slot: string;
  url: string;
  expiresAt: string;
}

// The slot of a draft: 404 slot_not_found when it is not the form of a slot or its document is
// not in the configuration of the draft. undefined when the saved answers do not require the
// document.
function requiredSlotOf(context: DraftContext, slot: string): UploadSlot | undefined {
  const parsed = parseSlot(slot);
  const { rules, facts } = context.drive;
  if (parsed === null) throw new CodedHttpException(404, 'slot_not_found');
  if (typeof parsed === 'object') {
    if (!rules.documents.some((document) => document.id === parsed.documentId)) {
      throw new CodedHttpException(404, 'slot_not_found');
    }
  }
  const { effective } = effectiveValues(rules, context.row.fieldValues, context.profile);
  return uploadSlotsOf(facts, rules, effective).find((entry) => entry.slot === slot);
}

// The slot of a link or a confirm: 409 document_not_needed when the saved answers do not require
// the document.
function slotOf(context: DraftContext, slot: string): UploadSlot {
  const found = requiredSlotOf(context, slot);
  if (found === undefined) throw new CodedHttpException(409, 'document_not_needed');
  return found;
}

// The slots that get a print copy (design §12.1): not the documents.
const PRINT_SLOTS: readonly string[] = ['photo', 'signature'];

@Injectable()
export class ApplicationFilesService {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(FILE_STORE) private readonly files: FileStoreHolder,
    @Inject(PRINT_QUEUE) private readonly prints: PrintQueueHolder,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** POST files: a signed PUT link for 1 key that the server chooses, and a pending row. */
  issueLink(req: Request, driveCode: string, body: unknown): Promise<UploadLink> {
    const parsed = parseLinkBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.guarded(req, driveCode, async () => {
      const context = await this.drafts.contextOf(req, driveCode);
      // R1-16: no upload after the submit.
      if (context.state === 'submitted') throw applicationSubmitted();
      const slot = slotOf(context, parsed.slot);
      if (context.window !== 'open') throw new CodedHttpException(409, 'drive_not_open');
      const { account, drive, db, now } = context;
      return issueUploadLink({
        req,
        logger: this.logger,
        files: this.files,
        db,
        accountId: account.id,
        drive,
        slot,
        declared: parsed,
        now,
        // R1-16: the lock of the draft row waits for a submit at the same time. A submitted
        // draft gets no pending row, and the signed link is never given (review fix 5).
        check: async (trx) => {
          const draft = await lockDraft(trx, account.id);
          if (draft !== undefined && draft.submittedAt !== null) throw applicationSubmitted();
        },
      });
    });
  }

  /** POST files/:uploadId/confirm: the check of the stored object, then the record of the file. */
  confirm(req: Request, driveCode: string, uploadId: string, body: unknown): Promise<DraftView> {
    const parsed = parseConfirmBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.guarded(req, driveCode, async () => {
      const context = await this.drafts.contextOf(req, driveCode);
      // R1-16: no upload after the submit.
      if (context.state === 'submitted') throw applicationSubmitted();
      const { account, db } = context;
      const row = UPLOAD_ID_PATTERN.test(uploadId)
        ? await readFileByUploadId(db, account.id, uploadId)
        : undefined;
      if (row === undefined) throw new CodedHttpException(404, 'upload_not_found');
      if (context.window !== 'open') throw new CodedHttpException(409, 'drive_not_open');
      switch (row.state) {
        case 'checked':
        case 'replaced':
          // A confirm that came first: the draft is read again (it can be newer than the context).
          // This answer and the 422 of a refused row stay the same after the deadline.
          return this.settled(req, context, row);
        case 'refused':
          throw fileInvalid(row.refusalCode ?? 'unreadable');
        case 'pending':
          break;
      }
      // The deadline applies only to a pending row: a confirm that came first keeps its answer.
      const { store, config } = this.files.get();
      const deadline = row.issuedAt.getTime() + config.uploadConfirmTtlSeconds * 1000;
      if (context.now.getTime() > deadline) throw new CodedHttpException(409, 'upload_expired');
      if (parsed.version !== context.row.version) {
        throw new CodedHttpException(409, 'draft_changed');
      }
      const check = await checkObject(store, row, slotOf(context, row.slot));
      if (check === undefined) throw fileInvalid('file_missing');
      if (!check.ok) return this.refuse(req, context, row, check.code, check.params);
      return this.accept(req, context, row, parsed.version);
    });
  }

  /**
   * GET files/:slot/link: a signed GET link for the checked file of the slot, after the permission
   * check. No window check: the read works after the close. The read writes nothing and has no
   * audit event.
   */
  readLink(req: Request, driveCode: string, slot: string): Promise<ReadLink> {
    return this.guarded(req, driveCode, async () => {
      const context = await this.drafts.contextOf(req, driveCode);
      const found = requiredSlotOf(context, slot);
      if (found === undefined) throw new CodedHttpException(404, 'file_not_found');
      const { account, db } = context;
      const file = (await readCheckedFiles(db, account.id)).find((entry) => entry.slot === slot);
      if (file === undefined) throw new CodedHttpException(404, 'file_not_found');
      const { store } = this.files.get();
      // A document is a download (planner decision P15); a photo and a signature show inline.
      const signed = await store.presignGet(file.objectKey, {
        attachment: found.kind === 'document',
      });
      return { slot: found.slot, url: signed.url, expiresAt: signed.expiresAt.toISOString() };
    });
  }

  // A refused file: the state refused with the code and the audit event in 1 transaction, then
  // 422 file_invalid with the code and the params.
  private async refuse(
    req: Request,
    context: DraftContext,
    row: FileRow,
    code: string,
    params: FileParams,
  ): Promise<DraftView> {
    const audit = auditContextOf(req, {
      action: 'application.file_refused',
      objectType: FILE_OBJECT_TYPE,
      objectId: context.account.id,
      newValue: { slot: row.slot, uploadId: row.uploadId, code },
    });
    const done = await withAudit(context.db, audit, async (trx) => {
      // R1-16: the lock of the draft row waits for a submit at the same time; a submitted draft
      // gets no refusal row and no audit event.
      const draft = await lockDraft(trx, context.account.id);
      if (draft !== undefined && draft.submittedAt !== null) throw applicationSubmitted();
      if (!(await refuseFile(trx, row.id, code))) throw new RowMoved();
    }).then(
      () => true,
      (error: unknown) => {
        if (error instanceof RowMoved) return false;
        throw error;
      },
    );
    if (!done) {
      // Another confirm of the same upload came first.
      const current = await readFileByUploadId(context.db, context.account.id, row.uploadId);
      if (current?.state === 'refused') throw fileInvalid(current.refusalCode ?? code);
      return this.settled(req, context, current);
    }
    this.logFile(req, context, row, 'file_refused', { code });
    throw fileInvalid(code, params);
  }

  // An accepted file: 1 transaction with the audit event (the version of the draft + 1, the old
  // checked file of the slot replaced, the row checked). Then the print job of a photo or a
  // signature, and the view with the new version.
  private async accept(
    req: Request,
    context: DraftContext,
    row: FileRow,
    expectedVersion: number,
  ): Promise<DraftView> {
    const { account, db, now } = context;
    // The checked file of the slot now. A confirm that changes it also changes the draft version,
    // so the transaction below rolls back when this value is old.
    const old = (await readCheckedFiles(db, account.id)).find((file) => file.slot === row.slot);
    const audit = auditContextOf(req, {
      action: 'application.file_added',
      objectType: FILE_OBJECT_TYPE,
      objectId: account.id,
      ...(old === undefined ? {} : { oldValue: { uploadId: old.uploadId } }),
      newValue: {
        slot: row.slot,
        uploadId: row.uploadId,
        contentType: row.contentType,
        sizeBytes: row.sizeBytes,
        sha256: row.sha256,
      },
    });
    const version = await withAudit(
      db,
      audit,
      async (trx) => {
        const bumped = await bumpDraftVersion(trx, {
          candidateId: account.id,
          expectedVersion,
          now,
        });
        if (bumped === undefined) throw new RowMoved();
        const replaced = await replaceCheckedFile(trx, account.id, row.slot);
        if (replaced !== old?.uploadId) throw new RowMoved();
        if (!(await markFileChecked(trx, row.id, now))) throw new RowMoved();
        return bumped;
      },
      { isolationLevel: 'read committed' },
    ).catch((error: unknown) => {
      if (error instanceof RowMoved || isCheckedSlotConflict(error)) return undefined;
      throw error;
    });
    if (version === undefined) {
      // R1-16: the submit came between the read of the context and this transaction.
      const draft = await readDraft(db, account.id);
      if (draft !== undefined && draft.submittedAt !== null) throw applicationSubmitted();
      return this.settled(req, context, await readFileByUploadId(db, account.id, row.uploadId));
    }
    if (PRINT_SLOTS.includes(row.slot)) {
      try {
        await this.prints.add({ driveCode: context.drive.code, fileId: row.id });
      } catch (error) {
        // The sweep of the worker adds the job later (design §15).
        this.logger.warn(
          {
            event: 'print_job_not_queued',
            ...this.fileFields(req, context, row),
            fileId: row.id,
            ...errorFields(error),
          },
          'print job not queued',
        );
      }
    }
    this.logFile(req, context, row, 'file_checked', { result: 'added' });
    return this.drafts.viewOfContext(req, context, { ...context.row, version, updatedAt: now });
  }

  // The answer of a repeated confirm, and after a transaction that changed no row: a checked (or
  // replaced) file gives the current view with the stored draft; else 409 draft_changed.
  private async settled(
    req: Request,
    context: DraftContext,
    row: FileRow | undefined,
  ): Promise<DraftView> {
    if (row?.state !== 'checked' && row?.state !== 'replaced') {
      throw new CodedHttpException(409, 'draft_changed');
    }
    this.logFile(req, context, row, 'file_checked', { result: 'unchanged' });
    const draft = await readDraft(context.db, context.account.id);
    return this.drafts.viewOfContext(req, context, draft ?? context.row);
  }

  // The fields of each log line of a file (planner decision P18).
  private fileFields(req: Request, context: DraftContext, row: FileRow): Record<string, unknown> {
    return {
      accountId: context.account.id,
      driveCode: context.drive.code,
      slot: row.slot,
      uploadId: row.uploadId,
      requestId: requestIdOf(req),
    };
  }

  private logFile(
    req: Request,
    context: DraftContext,
    row: FileRow,
    event: 'file_checked' | 'file_refused',
    fields: Record<string, string>,
  ): void {
    this.logger.info(
      { event, ...this.fileFields(req, context, row), ...fields },
      event.replaceAll('_', ' '),
    );
  }

  private guarded<T>(req: Request, driveCode: string, run: () => Promise<T>): Promise<T> {
    return guardFiles(this.logger, req, driveCode, run);
  }
}
