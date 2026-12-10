import { type DynamicModule, Module, type Type } from '@nestjs/common';
import type { AppConfig } from '@prb/config';
import { APP_GUARD } from '@nestjs/core';
import { LoginGuard } from './common/login.guard.js';
import { GROUP_MODULES } from './groups.js';
import { HealthController } from './health/health.controller.js';
import { HealthService } from './health/health.service.js';
import { StaffGuard } from './staff/staff.guard.js';
import { API_GROUP } from './tokens.js';

@Module({})
export class AppModule {
  // The modules of one group, plus the parts that each group has (health, login guard). The extra
  // modules can be dynamic modules (the account core of the candidate group, the staff core of the
  // admin group). The admin group has the guard of the staff accounts (R1-07).
  static forGroup(config: AppConfig, extraModules: (Type | DynamicModule)[] = []): DynamicModule {
    return {
      module: AppModule,
      imports: [...GROUP_MODULES[config.apiGroup], ...extraModules],
      controllers: [HealthController],
      providers: [
        { provide: API_GROUP, useValue: config.apiGroup },
        {
          provide: HealthService,
          // R1-39: the candidate group adds jobs, so it checks the Redis of the queue too.
          useFactory: () =>
            new HealthService(
              config.centralDatabaseUrl,
              config.redisUrl,
              config.apiGroup === 'candidate' ? config.redisQueueUrl : null,
            ),
        },
        {
          provide: APP_GUARD,
          useClass: config.apiGroup === 'admin' ? StaffGuard : LoginGuard,
        },
      ],
    };
  }
}
