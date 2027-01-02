// The files of the draft of the candidate group (R1-15) and the documents of the edit window (R1-85). The draft service and the drive
// connections come from ApplicationDraftModule; the runtime and the logger from AccountCoreModule
// (global). The file store is made at its first use (planner decision P8), and the queue of the
// print jobs at its first add.
import { Module } from '@nestjs/common';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { ApplicationDraftModule } from './application-draft.module.js';
import { ApplicationEditFilesController } from './application-edit-files.controller.js';
import { ApplicationEditFilesService } from './application-edit-files.service.js';
import { ApplicationFilesController } from './application-files.controller.js';
import { ApplicationFilesService } from './application-files.service.js';
import { EarlierDocumentsController } from './earlier-documents.controller.js';
import { EarlierDocumentsService } from './earlier-documents.service.js';
import { FileStoreHolder } from './file-store.provider.js';
import { PrintQueueHolder } from './print-queue.provider.js';
import { FILE_STORE, PRINT_QUEUE } from './tokens.js';

@Module({
  imports: [ApplicationDraftModule],
  controllers: [
    ApplicationFilesController,
    ApplicationEditFilesController,
    EarlierDocumentsController,
  ],
  providers: [
    ApplicationFilesService,
    ApplicationEditFilesService,
    EarlierDocumentsService,
    { provide: FILE_STORE, useFactory: () => new FileStoreHolder() },
    {
      provide: PRINT_QUEUE,
      useFactory: (runtime: AccountRuntime) => new PrintQueueHolder(runtime),
      inject: [ACCOUNT_RUNTIME],
    },
  ],
})
export class ApplicationFilesModule {}
