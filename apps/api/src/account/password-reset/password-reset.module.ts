// The password reset with an OTP (R1-06, design 16): the OTP request, the verify and the complete.
// The runtime comes from AccountCoreModule (global).
import { Module } from '@nestjs/common';
import { PasswordResetController } from './password-reset.controller.js';
import { PasswordResetService } from './password-reset.service.js';

@Module({
  controllers: [PasswordResetController],
  providers: [PasswordResetService],
})
export class PasswordResetModule {}
