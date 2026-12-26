// The official PDF of an advertisement in the admin group (R1-131). The browser sends the file to the
// store with a signed link (design §12.1); the API then checks the size, the checksum, the type and
// that the PDF opens. A second super admin approves it (design §8.4), and only then it is public. A
// super admin can remove it with a reason. The store of the drive configuration package has the SQL
// and the lock of the drive.
//
// Each change is 1 withAudit: the change and 1 audit event (design §14). A refusal throws in the
// callback, so it writes no event. Each read is 1 audit event with no change. No event and no log
// line has a key or a link of a file.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { errorFields, withAudit } from '@prb/audit';
import { ConfigError } from '@prb/config';
import {
  approveOfficialPdf,
  driveExists,
  readOfficialPdfs,
  readPdfUpload,
  removeOfficialPdf,
  settlePdfUpload,
  startPdfUpload,
  type CentralTables,
  type Db,
  type OfficialPdf,
  type OfficialPdfState,
} from '@prb/drive-config/publish';
import { FileStorageError, checkDeclared, newObjectKey, newUploadId } from '@prb/files';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import { findStaffById } from '@prb/staff';
import type { Request } from 'express';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import { UPLOAD_ID_PATTERN, type DeclaredFile } from '../application/file-body.js';
import type { FileStoreHolder } from '../application/file-store.provider.js';
import {
  RETRY_SECONDS,
  checkObject,
  fileInvalid,
  retryAfterOf,
} from '../application/file-upload.js';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import type { Person } from '../drive-publish/drive-publish.dto.js';
import { checkDriveCode, requiredReason } from '../drive-publish/drive-publish.service.js';
import { staffOf } from '../staff/request.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { OFFICIAL_PDF_STORE } from './tokens.js';

const PDF_TYPE = 'application/pdf';

/** PDF only, at most 10 MB, with no password (plan D5). */
const LIMITS = {
  contentTypes: [PDF_TYPE],
  minBytes: 1,
  maxBytes: 10 * 1024 * 1024,
  widthPx: null,
  heightPx: null,
  noPassword: true,
} as const;

// The tables of the store as a type that $extendTables of Kysely takes (an index signature).
type Tables = { [K in keyof CentralTables]: CentralTables[K] };

const READ_COMMITTED = { isolationLevel: 'read committed' } as const;

export interface PdfUploadLink {
  uploadId: string;
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface FileLink {
  url: string;
  expiresAt: string;
}

export interface PdfStateBody {
  driveCode: string;
  uploadId: string;
  state: OfficialPdfState;
}

/** 1 PDF. uploadedAt: the time of the check. */
export interface PdfItem {
  uploadId: string;
  sizeBytes: number;
  uploadedBy: Person;
  uploadedAt: string;
  approvedBy: Person | null;
  approvedAt: string | null;
}

export interface OfficialPdfBody {
  driveCode: string;
  maxBytes: number;
  waiting: PdfItem | null;
  public: PdfItem | null;
  /** The PDF that a super admin removed last. */
  removed:
    (PdfItem & { removedBy: Person | null; removedAt: string | null; reason: string }) | null;
}

type RefusalCode =
  | 'drive_not_found'
  | 'upload_not_found'
  | 'official_pdf_waiting'
  | 'official_pdf_changed'
  | 'approver_is_uploader';

const STATUS: Record<RefusalCode, number> = {
  drive_not_found: 404,
  upload_not_found: 404,
  official_pdf_waiting: 409,
  official_pdf_changed: 409,
  approver_is_uploader: 403,
};

function coded(code: RefusalCode): CodedHttpException {
  return new CodedHttpException(STATUS[code], code);
}

/** Another confirm of the same upload was first. The error rolls back the audit event too. */
class Settled extends Error {}

@Injectable()
export class OfficialPdfService {
  private readonly central: Kysely<CentralTables>;

  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(OFFICIAL_PDF_STORE) private readonly files: FileStoreHolder,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.central = runtime.db.$extendTables<Tables>();
  }

  /** The PDF that waits, the public one and the last removed one. Audit: official_pdf.read. */
  read(req: Request, driveCode: string): Promise<OfficialPdfBody> {
    return this.guarded(req, driveCode, () =>
      withAudit(
        this.runtime.db,
        auditContextOf(req, {
          action: 'official_pdf.read',
          objectType: 'drive',
          objectId: driveCode,
        }),
        async (trx) => {
          if (!(await driveExists(trx, driveCode))) throw coded('drive_not_found');
          return this.bodyOf(trx, driveCode);
        },
      ),
    );
  }

  /** A signed GET link of 60 s for the PDF that waits or is public. Audit: official_pdf.file_read. */
  readLink(req: Request, driveCode: string, uploadId: string): Promise<FileLink> {
    return this.guarded(req, driveCode, async () => {
      const objectKey = await withAudit(
        this.central,
        this.auditOf(req, driveCode, uploadId, { action: 'official_pdf.file_read' }),
        async (trx) => {
          const pdf = await this.uploadOf(trx, driveCode, uploadId);
          if (pdf.state !== 'waiting' && pdf.state !== 'public') throw coded('upload_not_found');
          return pdf.objectKey;
        },
      );
      const signed = await this.files.get().store.presignGet(objectKey, {
        attachment: true,
        fileName: `${driveCode}.pdf`,
        contentType: PDF_TYPE,
      });
      return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
    });
  }

  /** A signed PUT link for 1 key that the server chooses, and its pending row. */
  issueLink(req: Request, driveCode: string, declared: DeclaredFile): Promise<PdfUploadLink> {
    return this.guarded(req, driveCode, async () => {
      const allowed = checkDeclared(LIMITS, declared);
      if (!allowed.ok) throw fileInvalid(allowed.code, allowed.params);
      const { store, config } = this.files.get();
      const uploadId = newUploadId();
      const objectKey = newObjectKey(driveCode);
      const now = this.runtime.now();
      // No call to the store: the link is signed here, and it goes out only after the commit.
      const signed = await store.presignPut({ key: objectKey, ...declared });
      const { sizeBytes, sha256 } = declared;
      await withAudit(
        this.central,
        this.auditOf(req, driveCode, uploadId, {
          action: 'official_pdf.link_issued',
          newValue: { sizeBytes },
        }),
        async (trx) => {
          const result = await startPdfUpload(trx, {
            driveCode,
            uploadId,
            objectKey,
            sizeBytes,
            sha256,
            actorId: staffOf(req).account.id,
            now,
            linksPerHour: config.uploadLinksPerHour,
          });
          if (result.ok) return;
          if (result.code !== 'too_many_uploads') throw coded(result.code);
          throw new CodedHttpException(429, 'too_many_uploads', {
            retryAfterSeconds: retryAfterOf(result.oldest, now),
          });
        },
        READ_COMMITTED,
      );
      return {
        uploadId,
        method: 'PUT',
        url: signed.url,
        headers: signed.headers,
        expiresAt: signed.expiresAt.toISOString(),
      };
    });
  }

  /** The check of the stored file. A second confirm gives the same answer and writes nothing. */
  confirm(req: Request, driveCode: string, uploadId: string): Promise<PdfStateBody> {
    return this.guarded(req, driveCode, async () => {
      const pdf = await this.uploadOf(this.central, driveCode, uploadId);
      if (pdf.uploadedBy !== staffOf(req).account.id) throw coded('upload_not_found');
      if (pdf.state !== 'pending') return this.settled(driveCode, pdf);
      const { store, config } = this.files.get();
      const now = this.runtime.now();
      if (now.getTime() > pdf.issuedAt.getTime() + config.uploadConfirmTtlSeconds * 1000) {
        throw new CodedHttpException(409, 'upload_expired');
      }
      const row = { ...pdf, contentType: PDF_TYPE };
      const check = await checkObject(store, row, { limits: LIMITS });
      if (check === undefined) throw fileInvalid('file_missing');
      const settled = await this.settle(req, driveCode, pdf, check.ok ? null : check.code);
      if (!check.ok && settled.state === 'refused') throw fileInvalid(check.code, check.params);
      return this.settled(driveCode, settled);
    });
  }

  /** The approval by a second super admin: the PDF is public now. */
  approve(req: Request, driveCode: string, uploadId: string): Promise<PdfStateBody> {
    return this.guarded(req, driveCode, async () => {
      await this.uploadOf(this.central, driveCode, uploadId);
      await withAudit(
        this.central,
        this.auditOf(req, driveCode, uploadId, {
          action: 'official_pdf.approved',
          oldValue: { state: 'waiting' },
        }),
        async (trx) => {
          const result = await approveOfficialPdf(trx, this.stepOf(req, driveCode, uploadId));
          if (!result.ok) throw coded(result.code);
          return result.replaced;
        },
        { ...READ_COMMITTED, newValue: (replaced) => ({ state: 'public', replaced }) },
      );
      return { driveCode, uploadId, state: 'public' };
    });
  }

  /**
   * The removal of the PDF that waits or is public, with a reason. `seen`: the state that the person
   * saw; a PDF that another person approved after that stays (409). The file stays in the store.
   */
  remove(
    req: Request,
    driveCode: string,
    uploadId: string,
    seen: 'waiting' | 'public',
    reasonText: string | undefined,
  ): Promise<PdfStateBody> {
    return this.guarded(req, driveCode, async () => {
      const reason = requiredReason(reasonText);
      await this.uploadOf(this.central, driveCode, uploadId);
      await withAudit(
        this.central,
        this.auditOf(req, driveCode, uploadId, {
          action: 'official_pdf.removed',
          oldValue: { state: seen },
          newValue: { state: 'removed' },
          reason,
        }),
        async (trx) => {
          const step = this.stepOf(req, driveCode, uploadId);
          const result = await removeOfficialPdf(trx, { ...step, seen, reason });
          if (!result.ok) throw coded(result.code);
        },
        READ_COMMITTED,
      );
      return { driveCode, uploadId, state: 'removed' };
    });
  }

  // The answer of an upload that has a result.
  private settled(driveCode: string, pdf: OfficialPdf): PdfStateBody {
    if (pdf.state === 'refused') throw fileInvalid(pdf.refusalCode ?? 'unreadable');
    return { driveCode, uploadId: pdf.uploadId, state: pdf.state };
  }

  // Writes the result of the check. Another confirm of the same upload can be first: then the
  // transaction rolls back, and the answer is the row of that confirm.
  private async settle(
    req: Request,
    driveCode: string,
    pdf: OfficialPdf,
    refusalCode: string | null,
  ): Promise<OfficialPdf> {
    const { uploadId, sizeBytes, sha256 } = pdf;
    const action: AuditAction =
      refusalCode === null
        ? { action: 'official_pdf.uploaded', newValue: { state: 'waiting', sizeBytes, sha256 } }
        : { action: 'official_pdf.refused', newValue: { state: 'refused', code: refusalCode } };
    try {
      await withAudit(
        this.central,
        this.auditOf(req, driveCode, uploadId, action),
        async (trx) => {
          const step = this.stepOf(req, driveCode, uploadId);
          const result = await settlePdfUpload(trx, { ...step, refusalCode });
          if (!result.ok) throw coded(result.code);
          if (!result.changed) throw new Settled();
        },
        READ_COMMITTED,
      );
    } catch (error) {
      if (!(error instanceof Settled)) throw error;
    }
    return this.uploadOf(this.central, driveCode, uploadId);
  }

  private stepOf(req: Request, driveCode: string, uploadId: string) {
    return { driveCode, uploadId, actorId: staffOf(req).account.id, now: this.runtime.now() };
  }

  private auditOf(req: Request, driveCode: string, uploadId: string, action: AuditAction) {
    return auditContextOf(req, {
      ...action,
      objectType: 'official_pdf',
      objectId: `${driveCode}/${uploadId}`,
    });
  }

  private async uploadOf(db: Db, driveCode: string, uploadId: string): Promise<OfficialPdf> {
    const pdf = UPLOAD_ID_PATTERN.test(uploadId)
      ? await readPdfUpload(db, driveCode, uploadId)
      : undefined;
    if (pdf === undefined) throw coded('upload_not_found');
    return pdf;
  }

  private async bodyOf(trx: Transaction<unknown>, driveCode: string): Promise<OfficialPdfBody> {
    const found = await readOfficialPdfs(trx, driveCode);
    const person = async (id: string): Promise<Person> => ({
      id,
      name: (await findStaffById(trx, id))?.name ?? '',
    });
    const personOrNull = async (id: string | null): Promise<Person | null> =>
      id === null ? null : person(id);
    const item = async (pdf: OfficialPdf): Promise<PdfItem> => ({
      uploadId: pdf.uploadId,
      sizeBytes: pdf.sizeBytes,
      uploadedBy: await person(pdf.uploadedBy),
      uploadedAt: (pdf.checkedAt ?? pdf.issuedAt).toISOString(),
      approvedBy: await personOrNull(pdf.approvedBy),
      approvedAt: pdf.approvedAt?.toISOString() ?? null,
    });
    const { waiting, removed } = found;
    return {
      driveCode,
      maxBytes: LIMITS.maxBytes,
      waiting: waiting === null ? null : await item(waiting),
      public: found.public === null ? null : await item(found.public),
      removed:
        removed === null
          ? null
          : {
              ...(await item(removed)),
              removedBy: await personOrNull(removed.endedBy),
              removedAt: removed.endedAt?.toISOString() ?? null,
              reason: removed.endReason ?? '',
            },
    };
  }

  // An HttpException goes to the caller. The store or its settings: 503 storage_unavailable; each
  // other error: 500 with no detail. Each gives 1 log line with the name and the code of the error.
  private async guarded<T>(req: Request, driveCode: string, run: () => Promise<T>): Promise<T> {
    checkDriveCode(driveCode);
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const fields = {
        accountId: staffOf(req).account.id,
        driveCode,
        ...errorFields(error),
        requestId: requestIdOf(req),
      };
      if (error instanceof FileStorageError || error instanceof ConfigError) {
        const settings = error instanceof ConfigError ? { settings: [...error.variables] } : {};
        this.logger.warn(
          { event: 'official_pdf_storage_unavailable', ...fields, ...settings },
          'official PDF: file storage unavailable',
        );
        throw new CodedHttpException(503, 'storage_unavailable', {
          retryAfterSeconds: RETRY_SECONDS,
        });
      }
      this.logger.error({ event: 'official_pdf_failed', ...fields }, 'official PDF error');
      throw new InternalServerErrorException();
    }
  }
}
