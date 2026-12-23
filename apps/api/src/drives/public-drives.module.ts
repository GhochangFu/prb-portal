// The public list of the published drives in the candidate group (R1-97). The runtime comes from
// AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { PublicDrivesController } from './public-drives.controller.js';
import { PublicDrivesService } from './public-drives.service.js';

@Module({
  controllers: [PublicDrivesController],
  providers: [PublicDrivesService],
})
export class PublicDrivesModule {}
