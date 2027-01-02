// The helpdesk of the admin group (R1-25). It needs the Aadhaar key ring and FILES_SCAN of the
// settings, so
// createApp adds it with groupCoreModules (as StaffCoreModule), not through GROUP_MODULES of
// groups.ts (a list of classes with no settings). STAFF_RUNTIME and LOGGER come from the global
// modules of the admin group. The drive connections and the file store are made at their first
// use (the holders of apps/api/src/application, planner decisions P7 and P9).
import { type DynamicModule, Module } from '@nestjs/common';
import type { FilesScan } from '@prb/files';
import type { AadhaarKeyRing } from '@prb/profile';
import { DriveConnectionsHolder } from '../application/drive-connections.provider.js';
import { FileStoreHolder } from '../application/file-store.provider.js';
import { DRIVE_CONNECTIONS, FILE_STORE } from '../application/tokens.js';
import { HelpdeskController } from './helpdesk.controller.js';
import { HelpdeskService } from './helpdesk.service.js';
import { HelpdeskProfileReader } from './profile-read.js';
import { HELPDESK_KEYS, HELPDESK_SCAN } from './tokens.js';

export interface HelpdeskConfig {
  aadhaarKeys: AadhaarKeyRing;
  filesScan: FilesScan;
}

@Module({})
export class HelpdeskModule {
  static forConfig(config: HelpdeskConfig): DynamicModule {
    return {
      module: HelpdeskModule,
      controllers: [HelpdeskController],
      providers: [
        HelpdeskService,
        HelpdeskProfileReader,
        { provide: HELPDESK_KEYS, useValue: config.aadhaarKeys },
        { provide: HELPDESK_SCAN, useValue: config.filesScan },
        { provide: DRIVE_CONNECTIONS, useFactory: () => new DriveConnectionsHolder() },
        { provide: FILE_STORE, useFactory: () => new FileStoreHolder() },
      ],
    };
  }
}
