// The staff change of a lost mobile number or e-mail address (R1-105) in the admin group: the
// finder of the candidate and the create of a request. STAFF_RUNTIME and LOGGER come from the
// global modules of the admin group.
import { Module } from '@nestjs/common';
import { ContactRequestController } from './contact-request.controller.js';
import { ContactRequestService } from './contact-request.service.js';
import { ContactFinderController } from './finder.controller.js';
import { ContactFinderService } from './finder.service.js';

@Module({
  controllers: [ContactFinderController, ContactRequestController],
  providers: [ContactFinderService, ContactRequestService],
})
export class ContactRequestAdminModule {}
