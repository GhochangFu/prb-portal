// The application draft of the candidate group (R1-14). The runtime and the logger come from
// AccountCoreModule (global). The drive connections are made at their first use. The final submit
// (R1-16) is a service of this module. The module exports only the draft service: the files of
// the draft (R1-15) get the drive database through it.
import { Module } from '@nestjs/common';
import { ApplicationDraftController } from './application-draft.controller.js';
import { ApplicationDraftService } from './application-draft.service.js';
import { ApplicationSubmitService } from './application-submit.service.js';
import { DriveConnectionsHolder } from './drive-connections.provider.js';
import { DRIVE_CONNECTIONS } from './tokens.js';

@Module({
  controllers: [ApplicationDraftController],
  providers: [
    ApplicationDraftService,
    ApplicationSubmitService,
    { provide: DRIVE_CONNECTIONS, useFactory: () => new DriveConnectionsHolder() },
  ],
  exports: [ApplicationDraftService],
})
export class ApplicationDraftModule {}
