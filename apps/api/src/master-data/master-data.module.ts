// The master data of the admin group (R1-107). STAFF_RUNTIME and LOGGER come from the global
// modules of the admin group.
import { Module } from '@nestjs/common';
import { MasterDataController } from './master-data.controller.js';
import { MasterDataService } from './master-data.service.js';

@Module({ controllers: [MasterDataController], providers: [MasterDataService] })
export class MasterDataModule {}
