// The service of the audit log view (R1-28). Each successful read writes 1 audit event in the
// central database (withAudit, design §14 point 1). A refused or failed read writes no event.
import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { AuditContext } from '@prb/audit';
import { LOGGER } from '@prb/http';
import type { StaffAccount } from '@prb/staff';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { AuditReadDatabases } from './audit-databases.js';

export interface AuditCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

@Injectable()
export class AuditViewService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditReadDatabases) private readonly databases: AuditReadDatabases,
  ) {}

  list(call: AuditCall, query: unknown): Promise<string> {
    return this.notBuilt(call, query);
  }

  detail(call: AuditCall, idText: string, query: unknown): Promise<string> {
    return this.notBuilt(call, idText, query);
  }

  chains(call: AuditCall, query: unknown): Promise<unknown> {
    return this.notBuilt(call, query);
  }

  export(call: AuditCall, query: unknown): Promise<void> {
    return this.notBuilt(call, query);
  }

  // A route that a later task builds: 500.
  private notBuilt(...parts: unknown[]): Promise<never> {
    return Promise.reject(new InternalServerErrorException(`not built (${String(parts.length)})`));
  }
}
