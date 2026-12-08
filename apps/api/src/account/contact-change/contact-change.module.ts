// The change of the mobile number or the e-mail address of a candidate with a session (R1-06,
// design 7 and 16): the OTP request, the verify and the change. The runtime comes from
// AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { ContactChangeController } from './contact-change.controller.js';
import { ContactChangeService } from './contact-change.service.js';

@Module({
  controllers: [ContactChangeController],
  providers: [ContactChangeService],
})
export class ContactChangeModule {}
