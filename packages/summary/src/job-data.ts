// The data of the summary jobs.
import { SummaryError } from './errors.js';

// The code of a drive: it is a name of a database, so it has a strict form.
export const DRIVE_CODE_PATTERN = /^[a-z][a-z0-9_]{0,52}$/;

// A plain object has the prototype of Object or no prototype.
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// Only {} or { driveCode: string }. The pattern of the code is not checked here: the job function
// checks it (invalid_drive_code).
export function parseRebuildJobData(data: unknown): { driveCode?: string } {
  if (!isPlainObject(data)) throw new SummaryError('invalid_job_data');
  const keys = Object.keys(data);
  if (keys.length === 0) return {};
  const driveCode = data.driveCode;
  if (keys.length !== 1 || keys[0] !== 'driveCode' || typeof driveCode !== 'string') {
    throw new SummaryError('invalid_job_data');
  }
  return { driveCode };
}
