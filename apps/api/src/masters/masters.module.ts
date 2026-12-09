// The masters read routes of the candidate group (R1-12): the district, subdivision and police
// station lists of the address forms. The runtime comes from AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { MastersController } from './masters.controller.js';

@Module({
  controllers: [MastersController],
})
export class MastersModule {}
