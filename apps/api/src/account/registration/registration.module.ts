// The registration of a candidate (R1-06, owner decision 3): steps 1 and 2 (the start and the
// e-mail step). The runtime comes from AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';

@Module({
  controllers: [RegistrationController],
  providers: [RegistrationService],
})
export class RegistrationModule {}
