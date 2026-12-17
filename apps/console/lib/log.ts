// The log of the console server: 1 JSON line on standard output for each event. A line never has
// a cookie, a token, a header value or the value of ADMIN_API_URL: the callers give only the
// fields below.
import 'server-only';

export interface LogFields {
  event: string;
  requestId: string;
  path?: string;
  status?: number;
  errorName?: string;
  role?: string; // the code of a staff role (no secret)
  setting?: string; // the name of a bad setting (never its value)
}

export function log(fields: LogFields): void {
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), ...fields })}\n`);
}
