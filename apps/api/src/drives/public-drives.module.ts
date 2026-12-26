// The public list of the published drives (R1-97) and their advertisements (R1-103) in the candidate
// group. The runtime comes from AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { FileStoreHolder } from '../application/file-store.provider.js';
import { OFFICIAL_PDF_STORE } from '../official-pdf/tokens.js';
import { PublicAdvertisementsController } from './public-advertisements.controller.js';
import { PublicDrivesController } from './public-drives.controller.js';
import { PublicDrivesService } from './public-drives.service.js';

@Module({
  controllers: [PublicAdvertisementsController, PublicDrivesController],
  providers: [
    PublicDrivesService,
    // The store is made at the first link of an official PDF (R1-131).
    { provide: OFFICIAL_PDF_STORE, useFactory: () => new FileStoreHolder() },
  ],
})
export class PublicDrivesModule {}
