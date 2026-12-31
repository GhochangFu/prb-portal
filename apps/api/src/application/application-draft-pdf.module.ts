// The draft PDF before the final submit (R1-153). The checks of the content are those of the submit
// service. The file store of the module is made at its first use (as R1-15 P8).
import { Module } from '@nestjs/common';
import { ApplicationDraftModule } from './application-draft.module.js';
import { ApplicationDraftPdfController } from './application-draft-pdf.controller.js';
import { ApplicationDraftPdfService } from './application-draft-pdf.service.js';
import { DraftPdfQueueHolder } from './draft-pdf-queue.provider.js';
import { FileStoreHolder } from './file-store.provider.js';
import { DRAFT_PDF_STORE } from './tokens.js';

@Module({
  imports: [ApplicationDraftModule],
  controllers: [ApplicationDraftPdfController],
  providers: [
    ApplicationDraftPdfService,
    DraftPdfQueueHolder,
    { provide: DRAFT_PDF_STORE, useFactory: () => new FileStoreHolder() },
  ],
})
export class ApplicationDraftPdfModule {}
