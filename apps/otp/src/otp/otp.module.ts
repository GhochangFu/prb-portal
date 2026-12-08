import { Module } from '@nestjs/common';
import { BotCheckController } from './bot-check.controller.js';
import { OtpController } from './otp.controller.js';
import { OtpRuntimeService } from './otp.runtime.js';

// The OTP routes and the challenge route of the bot check. It needs OTP_RUNTIME and LOGGER, which
// createApp gives.
@Module({ controllers: [OtpController, BotCheckController], providers: [OtpRuntimeService] })
export class OtpModule {}
