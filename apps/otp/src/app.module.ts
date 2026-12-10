import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { HealthService } from './health/health.service.js';
import { OtpModule } from './otp/otp.module.js';
import { REDIS_QUEUE_URL, REDIS_URL } from './tokens.js';

// The OTP service has 4 routes: the health check, the 2 OTP routes (owner decision O1) and the
// challenge route of the bot check (R1-06). All routes are public: a person who registers or
// resets a password has no session (open point O8).
@Module({})
export class AppModule {
  static forRedis(
    redisUrl: string,
    redisQueueUrl: string,
    extraModules: Type[] = [],
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [OtpModule, ...extraModules],
      controllers: [HealthController],
      providers: [
        { provide: REDIS_URL, useValue: redisUrl },
        { provide: REDIS_QUEUE_URL, useValue: redisQueueUrl },
        HealthService,
      ],
    };
  }
}
