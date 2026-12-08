// The registration of a candidate (R1-06, owner decision 3): step 1 (the start), step 2 (the
// e-mail step) and step 3 (the complete). The runtime comes from AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';

@Module({
  controllers: [RegistrationController],
  providers: [RegistrationService],
})
export class RegistrationModule {}
