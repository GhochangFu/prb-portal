// The check of the write-once store at the start of a job that puts objects (the daily copy and
// the hourly anchor). A bucket without Object Lock (or a store that does not answer) gives 1 error
// line and the run fails before any put. The line holds no key and no URL.
import { AuditJobError } from '../errors.js';
import type { AuditStore } from '../store.js';
import type { AuditLogger } from './link.js';

export async function checkStore(store: AuditStore, logger: AuditLogger): Promise<void> {
  try {
    await store.assertWriteOnce();
  } catch (error) {
    logger.error(
      {
        event: 'audit_store_check_failed',
        reason: error instanceof AuditJobError ? error.code : 'store_error',
      },
      'audit store check failed',
    );
    throw error;
  }
}
