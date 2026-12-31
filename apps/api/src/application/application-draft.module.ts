// The application draft of the candidate group (R1-14). The runtime and the logger come from
// AccountCoreModule (global). The drive connections are made at their first use. The final submit
// (R1-16) and the edit after the submit (R1-22) are services of this module. The module exports
// the draft service (the files of the draft, R1-15, get the drive database through it) and the edit
// service (the uploads of the edit window, R1-85) and the submit service (its checks make the draft
// PDF too, R1-153). The
// holder of the current declaration texts (R1-60) stays in the module.
import { Module } from '@nestjs/common';
import { ApplicationDraftController } from './application-draft.controller.js';
import { ApplicationDraftService } from './application-draft.service.js';
import { ApplicationEditService } from './application-edit.service.js';
import { ApplicationPdfQueueHolder } from './application-pdf-queue.provider.js';
import { ApplicationSubmitService } from './application-submit.service.js';
import { DeclarationTextsHolder } from './declaration-texts.provider.js';
import { DriveConnectionsHolder } from './drive-connections.provider.js';
import { DECLARATION_TEXT_VERSIONS, DRIVE_CONNECTIONS } from './tokens.js';

@Module({
  controllers: [ApplicationDraftController],
  providers: [
    ApplicationDraftService,
    ApplicationSubmitService,
    ApplicationEditService,
    ApplicationPdfQueueHolder,
    { provide: DRIVE_CONNECTIONS, useFactory: () => new DriveConnectionsHolder() },
    { provide: DECLARATION_TEXT_VERSIONS, useFactory: () => new DeclarationTextsHolder() },
  ],
  exports: [ApplicationDraftService, ApplicationEditService, ApplicationSubmitService],
})
export class ApplicationDraftModule {}
