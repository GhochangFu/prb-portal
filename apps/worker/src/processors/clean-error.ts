// The clean error of a failed job (cheap fix 1): BullMQ keeps failedReason and stacktrace in
// Redis, and the message of the error can hold a URL or a key.
import { errorFields } from '@prb/audit';
import { UnrecoverableError } from 'bullmq';

// An error with only the name and the string code of the error; its message is the code, else
// the name. The worker logs the same name and code (errorFields of @prb/audit).
class CleanJobError extends Error {
  readonly code?: string;

  constructor(name: string, code: string | undefined) {
    super(code ?? name);
    this.name = name;
    if (code !== undefined) this.code = code;
  }
}

export function cleanError(error: unknown): Error {
  const { errorName, errorCode } = errorFields(error);
  return new CleanJobError(errorName, errorCode);
}

// The clean error of a job that a retry cannot fix: BullMQ moves the job to failed at once (it
// checks the class or the name UnrecoverableError). The code stays for the log line.
class CleanUnrecoverableError extends UnrecoverableError {
  readonly code?: string;

  constructor(code: string | undefined) {
    super(code ?? 'UnrecoverableError');
    this.name = 'UnrecoverableError';
    if (code !== undefined) this.code = code;
  }
}

/** The clean error of a job that must not run again: only its string code. */
export function cleanUnrecoverableError(error: unknown): Error {
  return new CleanUnrecoverableError(errorFields(error).errorCode);
}
