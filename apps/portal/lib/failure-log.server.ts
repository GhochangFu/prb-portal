// The log line of a request that failed while the page still answers (R1-97): the public drives,
// the parts of the dashboard and the contact request of the profile page. 1 JSON line on
// standard output, with a code and no value.
import 'server-only';

// A code with no value: the text of an error can have a URL or a part of a body.
function codeOf(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/^candidate_api_[a-z0-9_]+$/.test(message)) return message;
  const setting = /^([A-Z_]+) must be /.exec(message)?.[1];
  if (setting !== undefined) return `setting_${setting}`;
  // The error of AbortSignal.timeout.
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'candidate_api_timeout';
  }
  // A body that is not JSON.
  if (error instanceof SyntaxError) return 'candidate_api_bad_answer';
  return error instanceof TypeError ? 'candidate_api_network' : 'candidate_api_other';
}

type Facts = Record<string, string>;

/** `code` and `facts` must have no value of a candidate. */
export function logFailureCode(event: string, code: string, facts: Facts = {}): void {
  const line = { time: new Date().toISOString(), event, ...facts, code };
  process.stdout.write(`${JSON.stringify(line)}\n`);
}

export function logFailure(event: string, error: unknown, facts: Facts = {}): void {
  logFailureCode(event, codeOf(error), facts);
}
