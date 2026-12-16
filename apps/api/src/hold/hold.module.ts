// The queue of the held applications of a drive and the decision of a hold (R1-68) in the admin
// group. STAFF_RUNTIME and LOGGER come from the global modules of the admin group. HOLD_DRIVES is
// the own holder of the drive connections of this module (planner decision D8).
import { Module } from '@nestjs/common';
import { DriveConnectionsHolder } from '../application/drive-connections.provider.js';
import { HoldController } from './hold.controller.js';
import { HoldService } from './hold.service.js';
import { HOLD_DRIVES } from './tokens.js';

@Module({
  controllers: [HoldController],
  providers: [
    HoldService,
    { provide: HOLD_DRIVES, useFactory: () => new DriveConnectionsHolder() },
  ],
})
export class HoldModule {}
