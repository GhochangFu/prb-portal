// The failed tables of a run (finding I1). An error of one table of one database that is not
// "unavailable" gives that entry the status 'failed' and 1 error line, and the run goes on with
// the next table and database. The line holds the names of the database and the table, the name
// of the error and its code when the code is a string: never the message, which can hold a URL.
import type { AuditTable } from '../hash.js';
import type { AuditLogger } from './link.js';

// The fields of an error that can go to a log line or to a job error: its name, and its code when
// the code is a string (for example ECONNREFUSED or a SQLSTATE). Never the message: it can hold a
// URL. The worker uses the same function.
export function errorFields(error: unknown): { errorName: string; errorCode?: string } {
  const name = error instanceof Error ? error.name : typeof error;
  const code: unknown =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return { errorName: name, ...(typeof code === 'string' ? { errorCode: code } : {}) };
}

export function logTableFailed(
  logger: AuditLogger,
  database: string,
  table: AuditTable,
  error: unknown,
): void {
  logger.error(
    { event: 'audit_table_failed', database, table, ...errorFields(error) },
    'audit table failed',
  );
}
