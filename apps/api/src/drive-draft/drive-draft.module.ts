// The configuration drafts of the admin group (R1-108). STAFF_RUNTIME and LOGGER come from the
// global modules of the admin group.
import { Module } from '@nestjs/common';
import { DriveDraftController } from './drive-draft.controller.js';
import { DriveDraftService } from './drive-draft.service.js';

@Module({
  controllers: [DriveDraftController],
  providers: [DriveDraftService],
})
export class DriveDraftModule {}
