import { Module } from '@nestjs/common';
import { OtpController } from './otp.controller.js';
import { OtpRuntimeService } from './otp.runtime.js';

// The OTP routes. It needs OTP_RUNTIME and LOGGER, which createApp gives.
@Module({ controllers: [OtpController], providers: [OtpRuntimeService] })
export class OtpModule {}
