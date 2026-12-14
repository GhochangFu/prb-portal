// The audit log view of the admin group (R1-28, design §14). STAFF_RUNTIME and LOGGER come from
// the global modules of the admin group.
import { Module } from '@nestjs/common';
import { AuditReadDatabases } from './audit-databases.js';
import { AuditExportService } from './audit-export.service.js';
import { AuditViewController } from './audit-view.controller.js';
import { AuditViewService } from './audit-view.service.js';

@Module({
  controllers: [AuditViewController],
  providers: [AuditViewService, AuditExportService, AuditReadDatabases],
})
export class AuditViewModule {}
