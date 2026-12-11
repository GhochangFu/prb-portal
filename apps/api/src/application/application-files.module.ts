// The files of the draft of the candidate group (R1-15). The draft service and the drive
// connections come from ApplicationDraftModule; the runtime and the logger from AccountCoreModule
// (global). The file store is made at its first use (planner decision P8).
import { Module } from '@nestjs/common';
import { ApplicationDraftModule } from './application-draft.module.js';
import { ApplicationFilesController } from './application-files.controller.js';
import { ApplicationFilesService } from './application-files.service.js';
import { FileStoreHolder } from './file-store.provider.js';
import { FILE_STORE } from './tokens.js';

@Module({
  imports: [ApplicationDraftModule],
  controllers: [ApplicationFilesController],
  providers: [
    ApplicationFilesService,
    { provide: FILE_STORE, useFactory: () => new FileStoreHolder() },
  ],
})
export class ApplicationFilesModule {}
