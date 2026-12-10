// The duplicate queue of the admin group (R1-08). STAFF_RUNTIME and LOGGER come from the global
// modules of the admin group.
import { Module } from '@nestjs/common';
import { DuplicateController } from './duplicate.controller.js';
import { DuplicateService } from './duplicate.service.js';

@Module({ controllers: [DuplicateController], providers: [DuplicateService] })
export class DuplicateModule {}
