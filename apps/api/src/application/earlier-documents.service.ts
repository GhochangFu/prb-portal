// The documents of an earlier application (R1-172): a candidate uses a file of a submitted
// application of the same account, with its details, in the draft of another drive. The file is
// copied; the earlier drive is only read, and nothing links the 2 files after the copy. The design
// is docs/superpowers/specs/2027-01-02-use-earlier-documents-design.md.
//
// The switch is the setting REUSE_DOCUMENTS_DRIVES (reuse-config.ts). When it is off, the list is
// empty with no read of a database, and the 2 other routes give 404 earlier_document_not_found.
//
// The search. The central summary only names the drives to read, because it can be late; the state,
// the values and the files come from the drive database. Each drive is read in parallel with a time
// limit. When 1 of them fails, the search is not complete: the newest application can be in that
// drive, so there is no offer at all, and a link or a copy gives 503 drive_unavailable. For each
// slot the newest application that passes reuseDetails and the limits of the new drive counts.
//
// The order of the checks of a copy: the body (400), the switch (404), the draft (as contextOf),
// the submit (409), the window (409), the version (409 draft_changed), the slot (404), the source
// (404, 503), its number (409 earlier_document_changed), the stored object (422 file_invalid). Then
// 2 transactions, as an upload has. The first one counts the uploads of the last hour (429) and
// writes the pending row, so each object that a press puts has a row and counts. Then the put of the
// same bytes at a new key. The second one has the audit event of the copy: the locks in the order of
// the upload link (the files, then the draft row), the submit and the version again, the file, the
// details. A press that loses a race leaves a pending row, as an upload with no confirm.
//
// No log line has a key, a link, a checksum or a value of a detail.
import { createHash } from 'node:crypto';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  documentRowsOf,
  effectiveValues,
  parseSlot,
  reuseDetails,
  type DraftView,
  type ReusedDetails,
} from '@prb/application';
import { errorFields, withAudit } from '@prb/audit';
import { latestDayOf } from '@prb/drives';
import { checkDeclared, checkStoredFile, newObjectKey, newUploadId } from '@prb/files';
import type { SlotLimits } from '@prb/files';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import { readCandidateApplications } from '@prb/summary';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import {
  ApplicationDraftService,
  applicationSubmitted,
  isTooLarge,
  type DraftContext,
  type SubmittedSource,
} from './application-draft.service.js';
import type { DriveTrx } from './drive-connections.provider.js';
import { bumpDraftVersion, lockDraft, updateDraft } from './draft.store.js';
import { parseUseBody } from './file-body.js';
import { FileStoreHolder } from './file-store.provider.js';
import {
  FILE_OBJECT_TYPE,
  RETRY_SECONDS,
  RowMoved,
  fileInvalid,
  guardFiles,
  isCheckedSlotConflict,
  requireUploadLeft,
} from './file-upload.js';
import {
  insertPendingFile,
  lockCandidateFiles,
  markFileChecked,
  readCheckedFiles,
  replaceCheckedFile,
  type FileRow,
} from './file.store.js';
import { FILE_STORE } from './tokens.js';

/** A document that the draft can use. */
export interface EarlierDocument {
  slot: string;
  applicationNo: string;
  contentType: string;
  sizeBytes: number;
  details: Record<string, unknown>;
}

export interface EarlierLink {
  slot: string;
  applicationNo: string;
  url: string;
  expiresAt: string;
}

// The most earlier drives of 1 search, and the time that it waits for them.
const MAX_SOURCES = 10;
const SEARCH_MS = 2000;

// A document of the draft that can come from an earlier application.
interface OpenSlot {
  slot: string;
  documentId: string;
  limits: SlotLimits;
}

interface Found {
  driveCode: string;
  source: SubmittedSource;
  file: FileRow;
  reused: ReusedDetails;
}

class SourceTimeout extends Error {
  override readonly name = 'SourceTimeout';
}

function notFound(): CodedHttpException {
  return new CodedHttpException(404, 'earlier_document_not_found');
}

// The result of the work, or SourceTimeout after the time limit. A later error of the work is
// handled by the race.
async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new SourceTimeout());
    }, SEARCH_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class EarlierDocumentsService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(FILE_STORE) private readonly files: FileStoreHolder,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** GET earlier-documents: 1 entry for each document of the draft that has a source. */
  list(req: Request, driveCode: string): Promise<{ documents: EarlierDocument[] }> {
    return guardFiles(this.logger, req, driveCode, async () => {
      if (!this.isOn(driveCode)) return { documents: [] };
      const context = await this.drafts.contextOf(req, driveCode);
      if (context.state === 'submitted' || context.window !== 'open') return { documents: [] };
      const slots = await this.openSlotsOf(context);
      const sources = slots.length === 0 ? [] : await this.sourcesOf(req, context);
      const documents = slots.flatMap((slot): EarlierDocument[] => {
        const found = this.newestOf(context, slot, sources ?? []);
        if (found === undefined) return [];
        const { source, file, reused } = found;
        return [
          {
            slot: slot.slot,
            applicationNo: source.applicationNo,
            contentType: file.contentType,
            sizeBytes: file.sizeBytes,
            details: reused.details,
          },
        ];
      });
      return { documents };
    });
  }

  /** GET earlier-documents/:slot/link: a signed GET link for the earlier file. No write. */
  readLink(req: Request, driveCode: string, slot: string): Promise<EarlierLink> {
    return guardFiles(this.logger, req, driveCode, async () => {
      const context = await this.contextOf(req, driveCode);
      const { found } = await this.find(req, context, slot);
      // As the read link of the draft: a document is a download.
      const signed = await this.files
        .get()
        .store.presignGet(found.file.objectKey, { attachment: true });
      return {
        slot,
        applicationNo: found.source.applicationNo,
        url: signed.url,
        expiresAt: signed.expiresAt.toISOString(),
      };
    });
  }

  /** POST earlier-documents/:slot/use: the file and its details go into the draft. */
  copy(req: Request, driveCode: string, slot: string, body: unknown): Promise<DraftView> {
    const parsed = parseUseBody(body);
    if (parsed === null) throw new BadRequestException();
    return guardFiles(this.logger, req, driveCode, async () => {
      const context = await this.contextOf(req, driveCode);
      const { account, db, drive, now } = context;
      const draftChanged = new CodedHttpException(409, 'draft_changed');
      if (parsed.version !== context.row.version) throw draftChanged;
      const { found, limits } = await this.find(req, context, slot);
      if (found.source.applicationNo !== parsed.applicationNo) {
        throw new CodedHttpException(409, 'earlier_document_changed');
      }
      const { store, config } = this.files.get();
      // Before the read and the check of the file, which cost the most. The transaction tests it again.
      await requireUploadLeft(db, account.id, config.uploadLinksPerHour, now);

      const { contentType, sizeBytes, sha256 } = found.file;
      const bytes = await store.read(found.file.objectKey, sizeBytes);
      if (bytes === undefined) throw fileInvalid('file_missing');
      const digest = createHash('sha256').update(bytes).digest('base64');
      const check = checkStoredFile(limits, { contentType, sha256 }, bytes, digest);
      if (!check.ok) throw fileInvalid(check.code, check.params);
      const uploadId = newUploadId();
      const objectKey = newObjectKey(drive.code);
      const lockOpenDraft = async (trx: DriveTrx): Promise<void> => {
        await lockCandidateFiles(trx, account.id);
        const draft = await lockDraft(trx, account.id);
        if (draft !== undefined && draft.submittedAt !== null) throw applicationSubmitted();
        if (draft?.version !== parsed.version || draft.configVersion !== drive.version) {
          throw new RowMoved();
        }
      };
      const moved = (error: unknown): never => {
        if (error instanceof RowMoved || isCheckedSlotConflict(error)) throw draftChanged;
        if (isTooLarge(error)) throw new CodedHttpException(422, 'draft_too_large');
        throw error;
      };
      const reserved = auditContextOf(req, {
        action: 'application.file_link_issued',
        objectType: FILE_OBJECT_TYPE,
        objectId: account.id,
        newValue: { slot, uploadId, contentType, sizeBytes },
      });
      const fileId = await withAudit(
        db,
        reserved,
        async (trx) => {
          await lockOpenDraft(trx);
          await requireUploadLeft(trx, account.id, config.uploadLinksPerHour, now);
          return insertPendingFile(trx, {
            candidateId: account.id,
            uploadId,
            slot,
            objectKey,
            contentType,
            sizeBytes,
            sha256,
            configVersion: drive.version,
            now,
          });
        },
        { isolationLevel: 'read committed' },
      ).catch(moved);
      await store.put(objectKey, bytes, contentType);

      const audit = auditContextOf(req, {
        action: 'application.file_added',
        objectType: FILE_OBJECT_TYPE,
        objectId: account.id,
        newValue: {
          slot,
          uploadId,
          contentType,
          sizeBytes,
          sha256,
          source: { driveCode: found.driveCode, uploadId: found.file.uploadId },
        },
      });
      const { stored, section } = found.reused;
      const savedSections = drive.rules.form.sections
        .map(({ id }) => id)
        .filter((id) => id === section || context.row.savedSections.includes(id));
      const change = { candidateId: account.id, expectedVersion: parsed.version, now };
      const version = await withAudit(
        db,
        audit,
        async (trx) => {
          await lockOpenDraft(trx);
          // The slot had no file. A file now is a newer choice of the candidate.
          if ((await replaceCheckedFile(trx, account.id, slot)) !== undefined) throw new RowMoved();
          if (!(await markFileChecked(trx, fileId, now))) throw new RowMoved();
          const next =
            section === null
              ? await bumpDraftVersion(trx, change)
              : await updateDraft(trx, {
                  ...change,
                  configVersion: drive.version,
                  rulesVersion: drive.rulesVersion,
                  fieldValues: stored,
                  savedSections,
                });
          if (next === undefined) throw new RowMoved();
          return next;
        },
        { isolationLevel: 'read committed' },
      ).catch(moved);
      this.logger.info(
        {
          event: 'file_checked',
          accountId: account.id,
          driveCode: drive.code,
          slot,
          uploadId,
          requestId: requestIdOf(req),
          result: 'copied',
        },
        'file checked',
      );
      return this.drafts.viewOfContext(req, context, {
        ...context.row,
        version,
        updatedAt: now,
        ...(section === null ? {} : { fieldValues: stored, savedSections }),
      });
    });
  }

  private isOn(driveCode: string): boolean {
    return this.runtime.config.reuseDocuments.drives.has(driveCode);
  }

  // The open draft of a link or a copy: 404 when the switch is off, before any read.
  private async contextOf(req: Request, driveCode: string): Promise<DraftContext> {
    if (!this.isOn(driveCode)) throw notFound();
    const context = await this.drafts.contextOf(req, driveCode);
    if (context.state === 'submitted') throw applicationSubmitted();
    if (context.window !== 'open') throw new CodedHttpException(409, 'drive_not_open');
    return context;
  }

  // The documents that the saved answers need, that are not always new, and that have no file.
  private async openSlotsOf(context: DraftContext): Promise<OpenSlot[]> {
    const { drive, row, profile, db, account } = context;
    const { effective } = effectiveValues(drive.rules, row.fieldValues, profile);
    const full = new Set((await readCheckedFiles(db, account.id)).map((file) => file.slot));
    return documentRowsOf(drive.facts, drive.rules, effective).flatMap((document) => {
      const parsed = parseSlot(document.slot);
      if (parsed === null || typeof parsed === 'string') return [];
      const { documentId } = parsed;
      const open = document.needed && !full.has(document.slot);
      if (!open || this.runtime.config.reuseDocuments.never.has(documentId)) return [];
      return [{ slot: document.slot, documentId, limits: document.limits }];
    });
  }

  // The source of 1 slot: 404 slot_not_found, 404 earlier_document_not_found, 503
  // drive_unavailable when the search is not complete.
  private async find(
    req: Request,
    context: DraftContext,
    slot: string,
  ): Promise<{ found: Found; limits: SlotLimits }> {
    const parsed = parseSlot(slot);
    const { rules } = context.drive;
    if (
      parsed === null ||
      (typeof parsed === 'object' && !rules.documents.some(({ id }) => id === parsed.documentId))
    ) {
      throw new CodedHttpException(404, 'slot_not_found');
    }
    const open = (await this.openSlotsOf(context)).find((entry) => entry.slot === slot);
    if (open === undefined) throw notFound();
    const sources = await this.sourcesOf(req, context);
    if (sources === undefined) {
      throw new CodedHttpException(503, 'drive_unavailable', { retryAfterSeconds: RETRY_SECONDS });
    }
    const found = this.newestOf(context, open, sources);
    if (found === undefined) throw notFound();
    return { found, limits: open.limits };
  }

  // The submitted applications of the account in the other drives, the newest submit first.
  // undefined: a drive did not answer, so the newest application is not known.
  private async sourcesOf(
    req: Request,
    context: DraftContext,
  ): Promise<{ driveCode: string; source: SubmittedSource }[] | undefined> {
    const { account, drive } = context;
    // Also a draft: the summary can be late, and the draft is then a submitted application.
    const rows = (await readCandidateApplications(this.runtime.db, account.id)).filter(
      (row) => row.driveCode !== drive.code,
    );
    // With more drives the newest submit can be in a drive that is not read.
    if (rows.length > MAX_SOURCES) return undefined;
    const reads = await Promise.all(
      rows.map(async ({ driveCode }) => {
        try {
          const source = await inTime(this.drafts.submittedSource(req, driveCode, account.id));
          return source === undefined ? [] : [{ driveCode, source }];
        } catch (error) {
          this.logger.warn(
            {
              event: 'earlier_drive_skipped',
              accountId: account.id,
              driveCode,
              ...errorFields(error),
              requestId: requestIdOf(req),
            },
            'earlier drive skipped',
          );
          return undefined;
        }
      }),
    );
    const complete = reads.filter((read) => read !== undefined);
    if (complete.length < reads.length) return undefined;
    return complete
      .flat()
      .sort((a, b) => b.source.submittedAt.getTime() - a.source.submittedAt.getTime());
  }

  // The newest application whose file and details obey the rules of the draft.
  private newestOf(
    context: DraftContext,
    { slot, documentId, limits }: OpenSlot,
    sources: readonly { driveCode: string; source: SubmittedSource }[],
  ): Found | undefined {
    const { drive, row, profile, now } = context;
    for (const { driveCode, source } of sources) {
      const file = source.files.find((entry) => entry.slot === slot);
      if (file === undefined || !checkDeclared(limits, file).ok) continue;
      const reused = reuseDetails({
        documentId,
        source,
        target: {
          rules: drive.rules,
          stored: row.fieldValues,
          profile,
          day: latestDayOf(drive.facts, now),
        },
      });
      if (reused !== null) return { driveCode, source, file, reused };
    }
    return undefined;
  }
}
