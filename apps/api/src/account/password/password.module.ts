// The password change of a candidate with a session (R1-06, design 16). The runtime comes from
// AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { PasswordController } from './password.controller.js';
import { PasswordService } from './password.service.js';

@Module({
  controllers: [PasswordController],
  providers: [PasswordService],
})
export class PasswordModule {}
