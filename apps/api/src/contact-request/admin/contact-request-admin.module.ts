// The staff change of a lost mobile number or e-mail address (R1-105) in the admin group: the
// finder of the candidate, the create of a request and the review of the requests. STAFF_RUNTIME and LOGGER come from the
// global modules of the admin group.
import { Module } from '@nestjs/common';
import { ContactRequestController } from './contact-request.controller.js';
import { ContactRequestService } from './contact-request.service.js';
import { ContactFinderController } from './finder.controller.js';
import { ContactFinderService } from './finder.service.js';
import { ContactReviewService } from './review.service.js';

@Module({
  controllers: [ContactFinderController, ContactRequestController],
  providers: [ContactFinderService, ContactRequestService, ContactReviewService],
})
export class ContactRequestAdminModule {}
