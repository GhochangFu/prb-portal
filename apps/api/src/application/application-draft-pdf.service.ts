// The draft PDF before the final submit (R1-153, Board points C, part 3).
//
// ask: the checks of the submit up to the rules (ApplicationSubmitService.ready) and the place, so
// only an application that can be submitted gets a draft PDF. The server makes the content
// (DraftPdfSource) and its digest under the account lock. Only the latest row of the candidate
// counts: with the same digest it is the answer (no second PDF); else a new row. After the commit
// the content goes to the file store and the job to the queue; the worker makes the PDF. A lost job
// is added again by the sweep of the worker.
//
// open: a signed link of 60 s, and the time of the first opening. confirm: the tick of the
// candidate, after the opening. The submit then needs the latest row to be confirmed with the
// digest of the content that it stores (confirmedDraftPdf of the submit service).
//
// The way out (DRAFT_PDF=fallback): when the PDF failed, or is not made in 60 s, the candidate can
// confirm the preview page instead (kind `preview`). `required`: no way out. `off`: no draft PDF.
//
// More than 20 new contents in 1 hour: the row is `failed` with the code `limit` and no job, so the
// limit does not stop a submit. No log line has a value, a key, a link or a digest.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  draftPdfDigestOf,
  parseDraftPdfBody,
  parseDraftPdfConfirmBody,
  parsePlace,
  type DraftPdfSource,
} from '@prb/application';
import { errorFields, withAudit } from '@prb/audit';
import { ConfigError } from '@prb/config';
import {
  countDraftPdfs,
  draftPdfKeyOf,
  draftSourceKeyOf,
  insertDraftPdf,
  latestDraftPdf,
  markDraftPdfConfirmed,
  markDraftPdfFailed,
  markDraftPdfOpened,
  type DraftPdfRow,
} from '@prb/documents/draft';
import { FileStorageError, newUploadId } from '@prb/files';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import { profileOf } from '../drives/profile-input.js';
import { lockAccountInDrive } from './account-lock.js';
import { ApplicationDraftService, applicationSubmitted } from './application-draft.service.js';
import { ApplicationSubmitService } from './application-submit.service.js';
import { DraftPdfQueueHolder } from './draft-pdf-queue.provider.js';
import type { DriveDb } from './drive-connections.provider.js';
import { lockDraft, readDraft } from './draft.store.js';
import { FileStoreHolder } from './file-store.provider.js';
import { DRAFT_PDF_STORE } from './tokens.js';

const HOUR_MS = 3_600_000;
/** The new contents of 1 candidate and drive in 1 hour. */
const LIMIT_PER_HOUR = 20;
/** The wait after which the way out opens. */
const FALLBACK_AFTER_MS = 60_000;
const RETRY_SECONDS = 30;
const OBJECT_TYPE = 'application_draft_pdf';
const FILE_NAME = 'application-draft.pdf';

export interface DraftPdfAnswer {
  id: string;
  state: 'requested' | 'made' | 'failed';
  fallbackAllowed: boolean;
  opened: boolean;
  confirmed: boolean;
}

export interface DraftPdfLink {
  url: string;
  expiresAt: string;
}

// The latest row has the digest of the content: the transaction and its audit event roll back.
class SameContent extends Error {
  constructor(readonly row: DraftPdfRow) {
    super('SameContent');
  }
}

function notFound(): CodedHttpException {
  return new CodedHttpException(404, 'draft_pdf_not_found');
}

/**
 * The latest row serves the same content again: it is confirmed, or its PDF is there or is made. A
 * row whose files are removed (24 hours) serves no request: the candidate cannot open it.
 */
function serves(row: DraftPdfRow, digest: string): boolean {
  if (row.sourceDigest !== digest || row.removedAt !== null) return false;
  return row.confirmedAt !== null || row.state !== 'failed';
}

@Injectable()
export class ApplicationDraftPdfService {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(ApplicationSubmitService) private readonly submits: ApplicationSubmitService,
    @Inject(DraftPdfQueueHolder) private readonly queue: DraftPdfQueueHolder,
    @Inject(DRAFT_PDF_STORE) private readonly files: FileStoreHolder,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** POST draft-pdf: the draft PDF of the content now. */
  ask(req: Request, driveCode: string, body: unknown): Promise<DraftPdfAnswer> {
    const parsed = parseDraftPdfBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.drafts.guarded(req, driveCode, async () => {
      if (this.runtime.config.draftPdf === 'off') throw notFound();
      const current = await this.drafts.currentDrive(req, driveCode);
      const db = await this.drafts.driveDb(driveCode);
      const accountId = sessionOf(req).record.accountId;
      const publicId = newUploadId();
      let made: { row: DraftPdfRow; source: DraftPdfSource };
      try {
        made = await withAudit(
          db,
          this.auditOf(req, 'application.draft_pdf_requested', publicId),
          async (trx) => {
            // The lock and the reads of the submit, so a save and a request run one after the other.
            await lockAccountInDrive(trx, accountId);
            const { account } = await sessionAccountOf(this.runtime, req);
            const profile = await profileOf(this.runtime.db, account);
            const draft = await lockDraft(trx, accountId);
            if (draft === undefined) throw new CodedHttpException(404, 'draft_not_found');
            if (draft.submittedAt !== null) throw applicationSubmitted();
            const now = this.runtime.now();
            const ready = await this.submits.ready(trx, {
              req,
              current,
              profile,
              draft,
              version: parsed.version,
              now,
            });
            const place = parsePlace(parsed.place);
            if (!place.ok) throw new CodedHttpException(422, place.code);
            const source = ready.sourceOf(place.place, parsed.language);
            const digest = draftPdfDigestOf(source);
            const latest = await latestDraftPdf(trx, accountId);
            if (latest !== undefined && serves(latest, digest)) throw new SameContent(latest);
            const count = await countDraftPdfs(trx, accountId, new Date(now.getTime() - HOUR_MS));
            await insertDraftPdf(trx, {
              publicId,
              candidateId: accountId,
              sourceDigest: digest,
              configVersion: source.configVersion,
              errorCode: count >= LIMIT_PER_HOUR ? 'limit' : null,
              requestedAt: now,
            });
            const row = await latestDraftPdf(trx, accountId);
            if (row === undefined) throw new Error('the draft PDF row is missing');
            return { row, source };
          },
          {
            isolationLevel: 'read committed',
            newValue: ({ row }) => ({ configVersion: row.configVersion, state: row.state }),
          },
        );
      } catch (error) {
        if (error instanceof SameContent) return this.answerOf(error.row);
        throw error;
      }
      this.log(req, driveCode, 'draft_pdf_requested', { state: made.row.state });
      if (made.row.state === 'failed') return this.answerOf(made.row);
      if (!(await this.store(req, driveCode, publicId, made.source))) {
        await this.fail(req, db, publicId);
        return this.answerOf({ ...made.row, state: 'failed' });
      }
      try {
        await this.queue.add({ driveCode, draftPdfId: publicId });
      } catch (error) {
        // The sweep of the worker adds the job.
        this.warn(req, driveCode, 'draft_pdf_not_queued', error);
      }
      return this.answerOf(made.row);
    });
  }

  /** GET draft-pdf/:id: the state of the latest draft PDF of the account; 404 when it is removed. */
  read(req: Request, driveCode: string, id: string): Promise<DraftPdfAnswer> {
    return this.drafts.guarded(req, driveCode, async () => {
      const db = await this.dbOf(req, driveCode);
      const row = await this.rowOf(req, db, id);
      if (row.removedAt !== null) throw notFound();
      return this.answerOf(row);
    });
  }

  /** POST draft-pdf/:id/open: a signed link of 60 s. */
  open(req: Request, driveCode: string, id: string): Promise<DraftPdfLink> {
    return this.drafts.guarded(req, driveCode, async () => {
      const db = await this.dbOf(req, driveCode);
      const row = await this.rowOf(req, db, id);
      await this.requireDraft(req, db);
      if (row.removedAt !== null) throw notFound();
      if (row.state !== 'made') throw new CodedHttpException(409, 'draft_pdf_not_ready');
      let link: { url: string; expiresAt: Date };
      try {
        link = await this.files.get().store.presignGet(draftPdfKeyOf(driveCode, row.publicId), {
          attachment: true,
          fileName: FILE_NAME,
        });
      } catch (error) {
        if (!(error instanceof FileStorageError || error instanceof ConfigError)) throw error;
        this.warn(req, driveCode, 'draft_pdf_storage_unavailable', error);
        throw new CodedHttpException(503, 'storage_unavailable', {
          retryAfterSeconds: RETRY_SECONDS,
        });
      }
      await withAudit(
        db,
        this.auditOf(req, 'application.draft_pdf_opened', row.publicId),
        (trx) => markDraftPdfOpened(trx, row.id, this.runtime.now()),
        { isolationLevel: 'read committed' },
      );
      this.log(req, driveCode, 'draft_pdf_opened');
      return { url: link.url, expiresAt: link.expiresAt.toISOString() };
    });
  }

  /** POST draft-pdf/:id/confirm: the tick of the candidate. */
  confirm(req: Request, driveCode: string, id: string, body: unknown): Promise<DraftPdfAnswer> {
    const parsed = parseDraftPdfConfirmBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.drafts.guarded(req, driveCode, async () => {
      const db = await this.dbOf(req, driveCode);
      const row = await this.rowOf(req, db, id);
      await this.requireDraft(req, db);
      if (row.confirmedAt !== null) return this.answerOf(row);
      if (parsed.kind === 'pdf' && (row.state !== 'made' || row.openedAt === null)) {
        throw new CodedHttpException(409, 'draft_pdf_not_opened');
      }
      if (parsed.kind === 'preview' && !this.fallbackOf(row)) {
        throw new CodedHttpException(409, 'draft_pdf_not_ready');
      }
      const now = this.runtime.now();
      await withAudit(
        db,
        this.auditOf(req, 'application.draft_pdf_confirmed', row.publicId),
        (trx) => markDraftPdfConfirmed(trx, row.id, parsed.kind, now),
        { isolationLevel: 'read committed', newValue: () => ({ kind: parsed.kind }) },
      );
      this.log(req, driveCode, 'draft_pdf_confirmed', { kind: parsed.kind });
      return this.answerOf({ ...row, confirmedAt: now, confirmedKind: parsed.kind });
    });
  }

  private async dbOf(req: Request, driveCode: string): Promise<DriveDb> {
    // An unknown drive gives 404 drive_not_found.
    await this.drafts.currentDrive(req, driveCode);
    return this.drafts.driveDb(driveCode);
  }

  // The latest row of the account, when it has the ID; else 404 (also for the ID of another
  // candidate and of an older draft PDF).
  private async rowOf(req: Request, db: DriveDb, id: string): Promise<DraftPdfRow> {
    const row = await latestDraftPdf(db, sessionOf(req).record.accountId);
    if (row?.publicId !== id) throw notFound();
    return row;
  }

  private async requireDraft(req: Request, db: DriveDb): Promise<void> {
    const draft = await readDraft(db, sessionOf(req).record.accountId);
    if (draft !== undefined && draft.submittedAt !== null) throw applicationSubmitted();
  }

  private fallbackOf(row: DraftPdfRow): boolean {
    if (this.runtime.config.draftPdf !== 'fallback' || row.state === 'made') return false;
    const waitMs = this.runtime.now().getTime() - row.requestedAt.getTime();
    return row.state === 'failed' || waitMs >= FALLBACK_AFTER_MS;
  }

  private answerOf(row: DraftPdfRow): DraftPdfAnswer {
    return {
      id: row.publicId,
      state: row.state,
      fallbackAllowed: this.fallbackOf(row),
      opened: row.openedAt !== null,
      confirmed: row.confirmedAt !== null,
    };
  }

  // True when the content is in the file store.
  private async store(
    req: Request,
    driveCode: string,
    publicId: string,
    source: DraftPdfSource,
  ): Promise<boolean> {
    try {
      await this.files
        .get()
        .store.put(
          draftSourceKeyOf(driveCode, publicId),
          new TextEncoder().encode(JSON.stringify(source)),
          'application/json',
        );
      return true;
    } catch (error) {
      if (!(error instanceof FileStorageError || error instanceof ConfigError)) throw error;
      this.warn(req, driveCode, 'draft_pdf_storage_unavailable', error);
      return false;
    }
  }

  private async fail(req: Request, db: DriveDb, publicId: string): Promise<void> {
    const errorCode = 'storage_unavailable';
    await withAudit(
      db,
      this.auditOf(req, 'application.draft_pdf_failed', publicId),
      (trx) => markDraftPdfFailed(trx, publicId, errorCode),
      { isolationLevel: 'read committed', newValue: () => ({ errorCode }) },
    );
  }

  private auditOf(req: Request, action: string, objectId: string) {
    return auditContextOf(req, { action, objectType: OBJECT_TYPE, objectId });
  }

  private log(req: Request, driveCode: string, event: string, fields: object = {}): void {
    const { accountId } = sessionOf(req).record;
    this.logger.info(
      { event, accountId, driveCode, ...fields, requestId: requestIdOf(req) },
      event.replaceAll('_', ' '),
    );
  }

  private warn(req: Request, driveCode: string, event: string, error: unknown): void {
    // A bad setting: the names of the settings, never a value.
    const settings = error instanceof ConfigError ? { settings: [...error.variables] } : {};
    const { accountId } = sessionOf(req).record;
    this.logger.warn(
      {
        event,
        accountId,
        driveCode,
        ...errorFields(error),
        ...settings,
        requestId: requestIdOf(req),
      },
      event.replaceAll('_', ' '),
    );
  }
}
