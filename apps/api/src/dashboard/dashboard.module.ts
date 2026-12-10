// The dashboard of the admin group (R1-24). STAFF_RUNTIME and LOGGER come from the global modules
// of the admin group.
import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
