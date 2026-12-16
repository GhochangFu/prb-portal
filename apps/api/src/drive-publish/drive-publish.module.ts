// The configuration publish of the admin group (R1-29). STAFF_RUNTIME and LOGGER come from the
// global modules of the admin group. The port to the applications comes from a global module of
// application-source.ts when the app has one; else the service uses NO_APPLICATIONS. The download
// of a full re-check list (R1-55) has its own service.
import { Module } from '@nestjs/common';
import { DrivePublishController } from './drive-publish.controller.js';
import { DrivePublishService } from './drive-publish.service.js';
import { RecheckExportService } from './recheck-export.service.js';

@Module({
  controllers: [DrivePublishController],
  providers: [DrivePublishService, RecheckExportService],
})
export class DrivePublishModule {}
