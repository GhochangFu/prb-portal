// The core of the staff accounts (R1-07): the runtime, the route check at the start, the login, the
// enrolment, the log out and the routes of the own account. createApp adds it only to the admin group. It is
// global: StaffGuard and the feature modules of the group inject STAFF_RUNTIME.
import { type DynamicModule, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import type { StaffConfig } from '@prb/staff';
import { MeController } from './me/me.controller.js';
import { StaffRouteCheck } from './route-check.js';
import { EnrolmentController } from './session/enrolment.controller.js';
import { EnrolmentService } from './session/enrolment.service.js';
import { StaffLoginService } from './session/staff-login.service.js';
import { StaffSessionController } from './session/staff-session.controller.js';
import { openStaffRuntime, type StaffAppOptions, type StaffConnections } from './staff.runtime.js';
import { STAFF_RUNTIME } from './tokens.js';

@Module({})
export class StaffCoreModule {
  static forConfig(
    config: StaffConfig,
    options: StaffAppOptions,
    connections: StaffConnections,
  ): DynamicModule {
    return {
      module: StaffCoreModule,
      global: true,
      imports: [DiscoveryModule],
      controllers: [MeController, StaffSessionController, EnrolmentController],
      providers: [
        // The runtime closes its pool and its Redis client in its onModuleDestroy.
        {
          provide: STAFF_RUNTIME,
          useFactory: () => openStaffRuntime(config, connections, options),
        },
        StaffRouteCheck,
        StaffLoginService,
        EnrolmentService,
      ],
      exports: [STAFF_RUNTIME, StaffLoginService],
    };
  }
}
