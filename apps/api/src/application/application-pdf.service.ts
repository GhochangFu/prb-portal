// The download of the application PDF (R1-17 lead decision L7). The route takes no application ID
// and no account ID: the account comes from the session, the application from the drive database
// (the submitted application of the account), the document from the newest application_pdf row
// of the application (readCurrentDocument of @prb/documents/read: the API does not read the table
// itself, design §5.1). The answer is a signed GET link with attachment and the file name
// <applicationNo>.pdf (planner decision P10); the link needs no call to the store.
//
// The order of the checks: the session (401), the drive (404 drive_not_found), the submitted
// application of the account (404 application_not_found), the document (404 pdf_not_ready, also
// while the newest PDF row has an edit number below the edit count of the application), the
// link (503 storage_unavailable for a store or settings error). The route changes no row. Each
// signed link (the 302) writes 1 audit event application.pdf_downloaded through withAudit with no
// data change (owner decision of 2026-12-16, Q7 = DC4 (b)): the candidate, the object application
// and its ID, no value. A refusal writes no event. 1 log line application_pdf_link_issued with no
// key, no link and no number.
import { Inject, Injectable } from '@nestjs/common';
import { errorFields, withAudit } from '@prb/audit';
import { ConfigError } from '@prb/config';
import { readCurrentDocument } from '@prb/documents/read';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { FileStorageError } from '@prb/files';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { sessionOf } from '../account/request.js';
import { auditContextOf } from '../audit/request-audit.js';
import { ApplicationDraftService } from './application-draft.service.js';
import { PDF_FILE_STORE } from './application-pdf.tokens.js';
import { readApplication } from './application.store.js';
import { FileStoreHolder } from './file-store.provider.js';

// The Retry-After of a store that cannot sign a link.
const RETRY_SECONDS = 30;

@Injectable()
export class ApplicationPdfService {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(PDF_FILE_STORE) private readonly files: FileStoreHolder,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** The signed link of the PDF of the account of the session. */
  link(req: Request, driveCode: string): Promise<{ url: string }> {
    return this.drafts.guarded(req, driveCode, async () => {
      const accountId = sessionOf(req).record.accountId;
      // A code that is not the form of a drive code never reaches the registry.
      if (!DRIVE_CODE_PATTERN.test(driveCode)) throw new CodedHttpException(404, 'drive_not_found');
      const db = await this.drafts.driveDb(driveCode);
      const application = await readApplication(db, accountId);
      if (application === undefined) throw new CodedHttpException(404, 'application_not_found');
      // R1-22: no PDF while the PDF of the last edit is not made (the older PDF has old values).
      const document = await readCurrentDocument(db, application.id, {
        editCount: application.editCount,
      });
      if (document === undefined) throw new CodedHttpException(404, 'pdf_not_ready');
      let url: string;
      try {
        const signed = await this.files.get().store.presignGet(document.objectKey, {
          attachment: true,
          fileName: `${application.applicationNo}.pdf`,
        });
        url = signed.url;
      } catch (error) {
        if (!(error instanceof FileStorageError || error instanceof ConfigError)) throw error;
        // A bad setting: the names of the settings, never a value.
        const settings = error instanceof ConfigError ? { settings: [...error.variables] } : {};
        this.logger.warn(
          {
            event: 'application_pdf_storage_unavailable',
            accountId,
            driveCode,
            ...errorFields(error),
            ...settings,
            requestId: requestIdOf(req),
          },
          'application pdf: file storage unavailable',
        );
        throw new CodedHttpException(503, 'storage_unavailable', {
          retryAfterSeconds: RETRY_SECONDS,
        });
      }
      // The audit event of the download: no key, no link and no number in the row.
      await withAudit(
        db,
        auditContextOf(req, {
          action: 'application.pdf_downloaded',
          objectType: 'application',
          objectId: application.id,
        }),
        () => Promise.resolve(),
      );
      this.logger.info(
        {
          event: 'application_pdf_link_issued',
          accountId,
          driveCode,
          applicationId: application.id,
          documentId: document.id,
          requestId: requestIdOf(req),
        },
        'application pdf link issued',
      );
      return { url };
    });
  }
}
