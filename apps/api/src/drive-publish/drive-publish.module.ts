// The configuration publish of the admin group (R1-29). STAFF_RUNTIME and LOGGER come from the
// global modules of the admin group. RECHECK_SOURCE is the port to the submitted applications of
// the drive databases (R1-92), with the own holder of the drive connections of this module. A test
// gives another port with a global module of application-source.ts. The download of a full re-check
// list (R1-55) has its own service.
import { Module } from '@nestjs/common';
import { LOGGER } from '@prb/http';
import { DriveConnectionsHolder } from '../application/drive-connections.provider.js';
import { driveApplications } from './drive-applications.js';
import { DrivePublishController } from './drive-publish.controller.js';
import { DrivePublishService } from './drive-publish.service.js';
import { RecheckExportService } from './recheck-export.service.js';
import { RecheckRunner } from './recheck-runner.js';
import { RECHECK_DRIVES, RECHECK_SOURCE } from './tokens.js';

@Module({
  controllers: [DrivePublishController],
  providers: [
    DrivePublishService,
    RecheckExportService,
    RecheckRunner,
    { provide: RECHECK_DRIVES, useFactory: () => new DriveConnectionsHolder() },
    {
      provide: RECHECK_SOURCE,
      useFactory: driveApplications,
      inject: [RECHECK_DRIVES, LOGGER],
    },
  ],
})
export class DrivePublishModule {}
