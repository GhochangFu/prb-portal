// POST /helpdesk/search (R1-25, planner decision P11): the search form of /helpdesk sends its JSON
// body here with fetch, so the search text is never in a URL, the browser history or a log line.
// The checks, in this order: the session cookie (401), a body of at most 1024 bytes (413, before
// it is parsed; the limit of the admin group), a body that is a JSON object with the form token of
// the session (403), the search values (validateSearch, 400). Then 1 call to the admin
// group with only the checked body; the answer is JSON with Cache-Control: no-store. The console
// decides no permission: the admin group checks the permission, the Origin of the browser and each
// value again, and writes the audit event. The handler logs nothing of the body. Only POST is
// exported: Next.js answers 405 for each other method (and proxy.ts answers 405 for a write method
// before the handler).
import type { NextRequest } from 'next/server';
import { searchHelpdesk } from '../../../lib/admin-api.server';
import { consoleTrustProxyHops } from '../../../lib/console-env';
import { helpdeskTokenOk } from '../../../lib/form-token.server';
import { validateSearch } from '../../../lib/helpdesk-view';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../lib/request-info';
import { requestIdOfRequest } from '../../../lib/staff-context';

function answer(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The text of a member ('' when it is not a text).
function text(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  return typeof value === 'string' ? value : '';
}

// The largest body (bytes), as HELPDESK_BODY_MAX_BYTES of the admin group.
const BODY_MAX_BYTES = 1024;

// The text of the body, or null when it has more than BODY_MAX_BYTES bytes (the read stops there).
async function boundedText(request: NextRequest): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > BODY_MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (reader === undefined) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

// The default code of each status that the browser gets as it is from the admin group.
const PASSED: Readonly<Record<number, string>> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
};
// The form of an error code of the admin group (anything else is replaced by the default).
const ERROR_CODE = /^[a-z][a-z_]{0,63}$/;

export async function POST(request: NextRequest): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) {
    return answer(401, { error: 'unauthorized' });
  }
  const raw = await boundedText(request);
  if (raw === null) return answer(413, { error: 'payload_too_large' });
  const body = parsed(raw);
  if (!isObject(body) || !helpdeskTokenOk(token, body.token)) {
    return answer(403, { error: 'forbidden' });
  }
  const checked = validateSearch({
    kind: text(body, 'kind'),
    value: text(body, 'value'),
    dateOfBirth: text(body, 'dateOfBirth'),
  });
  if (!checked.ok) return answer(400, { error: 'bad_request' });

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const result = await searchHelpdesk(
    token,
    {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
      origin: request.headers.get('origin'),
    },
    checked.body,
  );
  if (!('network' in result)) {
    if (result.status === 200 && isObject(result.body)) return answer(200, result.body);
    const fallback = PASSED[result.status];
    if (fallback !== undefined) {
      const code = isObject(result.body) ? result.body.error : undefined;
      return answer(result.status, {
        error: typeof code === 'string' && ERROR_CODE.test(code) ? code : fallback,
      });
    }
  }
  return answer(502, { error: 'unavailable', requestId });
}
