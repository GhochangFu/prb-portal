// The clean error of a failed job (cheap fix 1): BullMQ keeps failedReason and stacktrace in
// Redis, and the message of the error can hold a URL or a key.
import { errorFields } from '@prb/audit';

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
