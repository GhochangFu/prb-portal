// The drive list of the candidate group (R1-13). The runtime comes from AccountCoreModule
// (global).
import { Module } from '@nestjs/common';
import { DriveListController } from './drive-list.controller.js';
import { DriveListService } from './drive-list.service.js';

@Module({
  controllers: [DriveListController],
  providers: [DriveListService],
})
export class DriveListModule {}
