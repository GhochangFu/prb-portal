// The public list of the published drives (R1-97) and their advertisements (R1-103) in the candidate
// group. The runtime comes from AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { PublicAdvertisementsController } from './public-advertisements.controller.js';
import { PublicDrivesController } from './public-drives.controller.js';
import { PublicDrivesService } from './public-drives.service.js';

@Module({
  controllers: [PublicAdvertisementsController, PublicDrivesController],
  providers: [PublicDrivesService],
})
export class PublicDrivesModule {}
