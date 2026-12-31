// The upload of a document in the edit window (R1-85, design §8.6). An edit can make a document
// necessary that the submitted application does not have (a change of the category to SC, ST or
// OBC needs the caste certificate). The candidate uploads it here, then saves the edit with the 2
// OTPs (application-edit.service.ts). An upload alone changes nothing in the application, so it
// needs no OTP; its version, its values and its edit count stay.
//
// A file of the submitted application (the photo, the signature, a document that the current
// values need) can never be replaced here: 409 document_not_needed. A file that no save uses yet
// can be replaced by a new one.
//
// The link. The order of the checks: the body (400), the drive (404), the application (404
// application_not_found, 409 application_not_submitted), held, cancelled, the window, the count
// (409, the codes of the edit), the version (409 application_changed), the slot (404
// slot_not_found; 409 document_not_needed for a picture), then the plan of the edit (planEdit) on
// the changes of the body with no uploaded file: only a document of its refusal document_needed
// gets a link. Another refusal of the plan is the refusal of the edit; a plan with no such
// document gives 409 document_not_needed. Then issueUploadLink (file-upload.ts) with the lock of
// the application row: the state, the count and the version again.
//
// The confirm. The same checks of the application, the upload ID (404 upload_not_found), then the
// state of the file row: checked or replaced gives the current view and refused the stored code
// (no write). A pending row: the version, the slot, the time limit (409 upload_expired), then the
// stored object as in R1-15. An accepted file: 1 transaction with the lock of the application row
// and the same checks on the locked row. So a confirm and a save of 1 candidate wait for each
// other, and a confirm after the save never replaces a file of the saved version.
//
// The files are those of R1-15 (table application_file, the same audit actions with editNo, the
// same log lines). No line has a key, a link, a checksum or a value of the changes.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { CandidateAccount } from '@prb/accounts';
import { parseSlot, planEdit, requiredDocumentsOfEdit, type UploadSlot } from '@prb/application';
import { withAudit } from '@prb/audit';
import { documentUploadRule, latestDayOf } from '@prb/drives';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import type { Drive } from './application-draft.service.js';
import {
  ApplicationEditService,
  planValuesOf,
  refusalOf,
  type EditView,
} from './application-edit.service.js';
import { readApplicationForEdit, type ApplicationRow } from './application.store.js';
import type { DriveDb, DriveTrx } from './drive-connections.provider.js';
import { UPLOAD_ID_PATTERN, parseConfirmBody, parseEditLinkBody } from './file-body.js';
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
import { FILE_STORE } from './tokens.js';

/** The application of a request and its drive at the version of the application. */
interface EditContext {
  current: Drive;
  db: DriveDb;
  account: CandidateAccount;
  row: ApplicationRow;
  drive: Drive;
}

// The document of a slot, with the limits of the version of the application: 404 slot_not_found
// for a text that is not a slot or a document that is not in the configuration; 409
// document_not_needed for a picture (it is part of the submitted application).
function documentOf(drive: Drive, slot: string): UploadSlot & { id: string } {
  const parsed = parseSlot(slot);
  if (parsed === null) throw new CodedHttpException(404, 'slot_not_found');
  if (typeof parsed === 'string') throw new CodedHttpException(409, 'document_not_needed');
  const document = drive.rules.documents.find((entry) => entry.id === parsed.documentId);
  if (document === undefined) throw new CodedHttpException(404, 'slot_not_found');
  const limits = documentUploadRule(drive.facts.uploads, document);
  return {
    id: document.id,
    slot,
    kind: 'document',
    label: { en: document.label.en, bn: document.label.bn },
    limits: { ...limits, contentTypes: [...limits.contentTypes], widthPx: null, heightPx: null },
  };
}

function applicationChanged(): CodedHttpException {
  return new CodedHttpException(409, 'application_changed');
}

@Injectable()
export class ApplicationEditFilesService {
  constructor(
    @Inject(ApplicationEditService) private readonly edits: ApplicationEditService,
    @Inject(FILE_STORE) private readonly files: FileStoreHolder,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** POST edit/files: a signed PUT link for a document that the changes make necessary. */
  issueLink(req: Request, driveCode: string, body: unknown): Promise<UploadLink> {
    const parsed = parseEditLinkBody(body);
    if (parsed === null) throw new BadRequestException();
    return guardFiles(this.logger, req, driveCode, async () => {
      const context = await this.contextOf(req, driveCode);
      const { account, db, row, drive } = context;
      const now = this.runtime.now();
      const editWindow = this.edits.checkState(row, drive, now);
      if (parsed.version !== row.editCount + 1) throw applicationChanged();
      const document = documentOf(drive, parsed.slot);
      const plan = planEdit({
        ...planValuesOf(row, drive.rules, editWindow),
        changes: parsed.changes,
        uploadedSlots: [],
        day: latestDayOf(drive.facts, now),
      });
      if (!plan.ok && plan.code !== 'document_needed') throw refusalOf(plan);
      if (plan.ok || !plan.documents.includes(document.id)) {
        throw new CodedHttpException(409, 'document_not_needed');
      }
      const { version, slot, contentType, sizeBytes, sha256 } = parsed;
      return issueUploadLink({
        req,
        logger: this.logger,
        files: this.files,
        db,
        accountId: account.id,
        drive,
        slot: document,
        declared: { slot, contentType, sizeBytes, sha256 },
        now,
        extra: { editNo: version },
        check: async (trx) => {
          await this.lockedRow(trx, context, version, now);
        },
      });
    });
  }

  /** POST edit/files/:uploadId/confirm: the check of the stored object, then the record. */
  confirm(req: Request, driveCode: string, uploadId: string, body: unknown): Promise<EditView> {
    const parsed = parseConfirmBody(body);
    if (parsed === null) throw new BadRequestException();
    return guardFiles(this.logger, req, driveCode, async () => {
      const context = await this.contextOf(req, driveCode);
      const { account, db, row, drive } = context;
      const file = UPLOAD_ID_PATTERN.test(uploadId)
        ? await readFileByUploadId(db, account.id, uploadId)
        : undefined;
      if (file === undefined) throw new CodedHttpException(404, 'upload_not_found');
      const now = this.runtime.now();
      this.edits.checkState(row, drive, now);
      switch (file.state) {
        case 'checked':
        case 'replaced':
          return this.settled(req, context, file);
        case 'refused':
          throw fileInvalid(file.refusalCode ?? 'unreadable');
        case 'pending':
          break;
      }
      const { version } = parsed;
      if (version !== row.editCount + 1) throw applicationChanged();
      const document = documentOf(drive, file.slot);
      this.checkNotNeeded(row, drive, document.id, now);
      const { store, config } = this.files.get();
      const deadline = file.issuedAt.getTime() + config.uploadConfirmTtlSeconds * 1000;
      if (now.getTime() > deadline) throw new CodedHttpException(409, 'upload_expired');
      const check = await checkObject(store, file, document);
      if (check === undefined) throw fileInvalid('file_missing');
      const input = { file, version, documentId: document.id, now };
      if (!check.ok) return this.refuse(req, context, input, check.code, check.params);
      return this.accept(req, context, input);
    });
  }

  // The submitted application of the account and its drive (the refusals of the edit).
  private async contextOf(req: Request, driveCode: string): Promise<EditContext> {
    const { current, db, account } = await this.edits.contextOf(req, driveCode);
    const row = await this.edits.submittedRow(db, account.id);
    const drive = await this.edits.driveOf(req, current, row);
    return { current, db, account, row, drive };
  }

  // 409 document_not_needed for a document that the current values need: its file is part of the
  // submitted application.
  private checkNotNeeded(row: ApplicationRow, drive: Drive, documentId: string, now: Date): void {
    const editWindow = this.edits.checkState(row, drive, now);
    const needed = requiredDocumentsOfEdit(planValuesOf(row, drive.rules, editWindow));
    if (needed.includes(documentId)) throw new CodedHttpException(409, 'document_not_needed');
  }

  // The lock of the application row (it waits for a save at the same time), then the state, the
  // window, the count and the version again on the locked row.
  private async lockedRow(
    trx: DriveTrx,
    context: EditContext,
    version: number,
    now: Date,
  ): Promise<ApplicationRow> {
    const row = await readApplicationForEdit(trx, context.account.id);
    if (row === undefined) throw new CodedHttpException(404, 'application_not_found');
    this.edits.checkState(row, context.drive, now);
    // A new version of the drive for the application (a corrigendum) also changes the checks.
    if (version !== row.editCount + 1 || row.configVersion !== context.row.configVersion) {
      throw applicationChanged();
    }
    return row;
  }

  // A refused file: the state refused and the audit event in 1 transaction, then 422 file_invalid.
  private async refuse(
    req: Request,
    context: EditContext,
    input: { file: FileRow; version: number; now: Date },
    code: string,
    params: FileParams,
  ): Promise<EditView> {
    const { file, version, now } = input;
    const { account, db } = context;
    const audit = auditContextOf(req, {
      action: 'application.file_refused',
      objectType: FILE_OBJECT_TYPE,
      objectId: account.id,
      newValue: { slot: file.slot, uploadId: file.uploadId, code, editNo: version },
    });
    const done = await withAudit(
      db,
      audit,
      async (trx) => {
        await this.lockedRow(trx, context, version, now);
        if (!(await refuseFile(trx, file.id, code))) throw new RowMoved();
        return true;
      },
      { isolationLevel: 'read committed' },
    ).catch((error: unknown) => {
      if (error instanceof RowMoved) return false;
      throw error;
    });
    if (!done) {
      // Another confirm of the same upload came first.
      const latest = await readFileByUploadId(db, account.id, file.uploadId);
      if (latest?.state === 'refused') throw fileInvalid(latest.refusalCode ?? code);
      return this.settled(req, context, latest);
    }
    this.logFile(req, context, file, 'file_refused', { code, editNo: version });
    throw fileInvalid(code, params);
  }

  // An accepted file: 1 transaction with the audit event (the old checked file of the slot
  // replaced, the row checked). The application row does not change.
  private async accept(
    req: Request,
    context: EditContext,
    input: { file: FileRow; version: number; documentId: string; now: Date },
  ): Promise<EditView> {
    const { file, version, documentId, now } = input;
    const { account, db, drive } = context;
    const old = (await readCheckedFiles(db, account.id)).find((entry) => entry.slot === file.slot);
    const audit = auditContextOf(req, {
      action: 'application.file_added',
      objectType: FILE_OBJECT_TYPE,
      objectId: account.id,
      ...(old === undefined ? {} : { oldValue: { uploadId: old.uploadId } }),
      newValue: {
        slot: file.slot,
        uploadId: file.uploadId,
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
        editNo: version,
      },
    });
    const done = await withAudit(
      db,
      audit,
      async (trx) => {
        const row = await this.lockedRow(trx, context, version, now);
        this.checkNotNeeded(row, drive, documentId, now);
        const replaced = await replaceCheckedFile(trx, account.id, file.slot);
        if (replaced !== old?.uploadId) throw new RowMoved();
        if (!(await markFileChecked(trx, file.id, now))) throw new RowMoved();
        return true;
      },
      { isolationLevel: 'read committed' },
    ).catch((error: unknown) => {
      if (error instanceof RowMoved || isCheckedSlotConflict(error)) return false;
      throw error;
    });
    if (!done) {
      return this.settled(req, context, await readFileByUploadId(db, account.id, file.uploadId));
    }
    this.logFile(req, context, file, 'file_checked', { result: 'added', editNo: version });
    return this.edits.viewOf(req, context);
  }

  // The answer of a repeated confirm, and after a transaction that changed no row: a checked (or
  // replaced) file gives the current view; else 409 application_changed (another file of the slot
  // came first).
  private async settled(
    req: Request,
    context: EditContext,
    file: FileRow | undefined,
  ): Promise<EditView> {
    if (file?.state !== 'checked' && file?.state !== 'replaced') throw applicationChanged();
    this.logFile(req, context, file, 'file_checked', { result: 'unchanged' });
    return this.edits.viewOf(req, context);
  }

  private logFile(
    req: Request,
    context: EditContext,
    file: FileRow,
    event: 'file_checked' | 'file_refused',
    fields: Record<string, string | number>,
  ): void {
    this.logger.info(
      {
        event,
        accountId: context.account.id,
        driveCode: context.drive.code,
        slot: file.slot,
        uploadId: file.uploadId,
        requestId: requestIdOf(req),
        ...fields,
      },
      event.replaceAll('_', ' '),
    );
  }
}
