// The call of a route of the master data (R1-107) and its errors, for the reads and the changes.
import { HttpException, InternalServerErrorException } from '@nestjs/common';
import { errorFields, type AuditContext } from '@prb/audit';
import { MasterChangeError, MasterStateRefused } from '@prb/profile';
import type { StaffAccount } from '@prb/staff';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import { httpErrorOf } from './errors.js';

export interface MasterDataCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

// An HttpException goes to the caller, and a refusal of @prb/profile gives its status and code.
// Each other error gives 1 log line (no value of a row) and 500 with no detail.
export async function guarded<T>(
  logger: Logger,
  call: MasterDataCall,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof MasterChangeError) throw httpErrorOf(error);
    logger.error(
      {
        event: 'master_data_admin_error',
        ...errorFields(error),
        // The message of MasterStateRefused is only the code of the loader.
        ...(error instanceof MasterStateRefused ? { loaderCode: error.message } : {}),
        accountId: call.actor.id,
        requestId: call.requestId,
      },
      'master data admin error',
    );
    throw new InternalServerErrorException();
  }
}
