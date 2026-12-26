// The official PDF of an advertisement in the admin group (R1-131). STAFF_RUNTIME and LOGGER come
// from the global modules of the admin group. The file store is made at its first use.
import { Module } from '@nestjs/common';
import { FileStoreHolder } from '../application/file-store.provider.js';
import { OfficialPdfController } from './official-pdf.controller.js';
import { OfficialPdfService } from './official-pdf.service.js';
import { OFFICIAL_PDF_STORE } from './tokens.js';

@Module({
  controllers: [OfficialPdfController],
  providers: [
    OfficialPdfService,
    { provide: OFFICIAL_PDF_STORE, useFactory: () => new FileStoreHolder() },
  ],
})
export class OfficialPdfModule {}
