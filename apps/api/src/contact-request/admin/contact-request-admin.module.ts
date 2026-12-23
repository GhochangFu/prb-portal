// The staff change of a lost mobile number or e-mail address (R1-105) in the admin group: the
// finder of the candidate. STAFF_RUNTIME and LOGGER come from the global modules of the admin
// group.
import { Module } from '@nestjs/common';
import { ContactFinderController } from './finder.controller.js';
import { ContactFinderService } from './finder.service.js';

@Module({
  controllers: [ContactFinderController],
  providers: [ContactFinderService],
})
export class ContactRequestAdminModule {}
