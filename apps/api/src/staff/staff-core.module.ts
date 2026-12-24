// The core of the staff accounts (R1-07): the runtime, the route check at the start, the login, the
// enrolment, the log out, the routes of the own account, the management of the staff accounts and
// the password reset with an OTP (R1-45).
// createApp adds it only to the admin group. It is global: StaffGuard and the feature modules of
// the group inject STAFF_RUNTIME.
import { type DynamicModule, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import type { OtpConfig } from '@prb/notify';
import type { StaffConfig } from '@prb/staff';
import { StaffAdminController } from './admin/staff-admin.controller.js';
import { StaffAdminService } from './admin/staff-admin.service.js';
import { MeController } from './me/me.controller.js';
import { StaffPasswordService } from './me/password.service.js';
import { StaffPasswordResetController } from './password-reset/staff-password-reset.controller.js';
import { StaffPasswordResetService } from './password-reset/staff-password-reset.service.js';
import { StaffRouteCheck } from './route-check.js';
import { EnrolmentController } from './session/enrolment.controller.js';
import { EnrolmentService } from './session/enrolment.service.js';
import { StaffSecondFactorController } from './session/second-factor.controller.js';
import { StaffSecondFactorService } from './session/second-factor.service.js';
import { StaffLoginService } from './session/staff-login.service.js';
import { StaffSessionController } from './session/staff-session.controller.js';
import { openStaffRuntime, type StaffAppOptions, type StaffConnections } from './staff.runtime.js';
import { STAFF_RUNTIME } from './tokens.js';

@Module({})
export class StaffCoreModule {
  static forConfig(
    config: StaffConfig,
    otp: OtpConfig,
    options: StaffAppOptions,
    connections: StaffConnections,
  ): DynamicModule {
    return {
      module: StaffCoreModule,
      global: true,
      imports: [DiscoveryModule],
      controllers: [
        MeController,
        StaffSessionController,
        StaffSecondFactorController,
        EnrolmentController,
        StaffAdminController,
        StaffPasswordResetController,
      ],
      providers: [
        // The runtime closes its queue, its pool and its Redis clients in its onModuleDestroy.
        {
          provide: STAFF_RUNTIME,
          useFactory: () => openStaffRuntime(config, otp, connections, options),
        },
        StaffRouteCheck,
        StaffLoginService,
        StaffSecondFactorService,
        EnrolmentService,
        StaffAdminService,
        StaffPasswordService,
        StaffPasswordResetService,
      ],
      exports: [STAFF_RUNTIME, StaffLoginService],
    };
  }
}
