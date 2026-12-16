// The download of the application PDF of the candidate group (R1-17). The draft service and the
// drive connections come from ApplicationDraftModule; the logger from AccountCoreModule (global).
// The file store of the module is made at its first use (as R1-15 P8).
import { Module } from '@nestjs/common';
import { ApplicationDraftModule } from './application-draft.module.js';
import { ApplicationPdfController } from './application-pdf.controller.js';
import { ApplicationPdfService } from './application-pdf.service.js';
import { PDF_FILE_STORE } from './application-pdf.tokens.js';
import { FileStoreHolder } from './file-store.provider.js';

@Module({
  imports: [ApplicationDraftModule],
  controllers: [ApplicationPdfController],
  providers: [
    ApplicationPdfService,
    { provide: PDF_FILE_STORE, useFactory: () => new FileStoreHolder() },
  ],
})
export class ApplicationPdfModule {}
