// The configuration publish of the admin group (R1-29). STAFF_RUNTIME and LOGGER come from the
// global modules of the admin group. The port to the applications comes from a global module of
// application-source.ts when the app has one; else the service uses NO_APPLICATIONS.
import { Module } from '@nestjs/common';
import { DrivePublishController } from './drive-publish.controller.js';
import { DrivePublishService } from './drive-publish.service.js';

@Module({ controllers: [DrivePublishController], providers: [DrivePublishService] })
export class DrivePublishModule {}
