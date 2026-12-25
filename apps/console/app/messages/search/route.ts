// POST /messages/search (R1-114): the search form of /messages sends its JSON body here with fetch,
// so the search text is never in a URL, the browser history or a log line. The checks, in this
// order: the session cookie (401), a body of at most 1024 bytes (413), a JSON object with the form
// token of the session (403), the search values (400). Then 1 call to the admin group with only the
// checked body. The console decides no permission: the admin group checks the permission, the Origin
// and each value again, hides the live codes, and writes the audit event. Only POST is exported.
import type { NextRequest } from 'next/server';
import { consoleTrustProxyHops } from '../../../lib/console-env';
import { messageSearchTokenOk } from '../../../lib/form-token.server';
import { boundedText, isObject, parsedJson, textOf } from '../../../lib/json-body';
import { callMessageSearch } from '../../../lib/message-api.server';
import { isMessageAnswer, validateMessageSearch } from '../../../lib/message-view';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../lib/request-info';
import { requestIdOfRequest } from '../../../lib/staff-context';

function answer(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

// The largest body (bytes): far more than a right body needs.
const BODY_MAX_BYTES = 1024;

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
  const raw = await boundedText(request, BODY_MAX_BYTES);
  if (raw === null) return answer(413, { error: 'payload_too_large' });
  const body = parsedJson(raw);
  if (!isObject(body) || !messageSearchTokenOk(token, body.token)) {
    return answer(403, { error: 'forbidden' });
  }
  const checked = validateMessageSearch({
    kind: textOf(body, 'kind'),
    value: textOf(body, 'value'),
  });
  if (!checked.ok) return answer(400, { error: 'bad_request' });

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const result = await callMessageSearch(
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
    if (result.status === 200 && isMessageAnswer(result.body)) return answer(200, result.body);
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
