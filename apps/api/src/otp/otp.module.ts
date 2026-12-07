import { Module } from '@nestjs/common';
import { OtpController } from './otp.controller.js';
import { OtpRuntimeService } from './otp.runtime.js';

// The OTP routes of the candidate group. It needs OTP_RUNTIME, which createApp gives only to the
// candidate group.
@Module({ controllers: [OtpController], providers: [OtpRuntimeService] })
export class OtpModule {}
