// The profile routes of the candidate group (R1-12). The runtime comes from AccountCoreModule
// (global). The profile has its own drive connections (R1-152): a change of the name or the date of
// birth looks in each drive, and must not use the connections of the submit.
import { Module } from '@nestjs/common';
import { DriveConnectionsHolder } from '../application/drive-connections.provider.js';
import { DRIVE_CONNECTIONS } from '../application/tokens.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
  controllers: [ProfileController],
  providers: [
    ProfileService,
    { provide: DRIVE_CONNECTIONS, useFactory: () => new DriveConnectionsHolder() },
  ],
})
export class ProfileModule {}
