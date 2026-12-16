// GET /audit-log/export: the CSV file of the filtered audit log (R1-28, design §14, planner
// decision D14). proxy.ts checked the session and audit.read; the admin group checks audit.export
// and writes the export event before the first byte. The route checks the filter of the URL (a bad
// value, or a key that is not a filter, gives a 400 page with no call to the admin group), sends 1
// call, and streams the body of the admin group with no buffer and no change of a byte. An export
// above the limit or an error goes back to the list page with a notice of a closed list. No answer
// has a detail of the admin group (design §16).
import type { NextRequest } from 'next/server';
import { openAuditExport } from '../../../lib/admin-api.server';
import {
  auditApiQuery,
  auditLinkQuery,
  queryText,
  readAuditPageQuery,
} from '../../../lib/audit-view';
import { AUDIT_TEXT, TEXT } from '../../../lib/messages';
import { consoleTrustProxyHops } from '../../../lib/console-env';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../lib/request-info';
import { endedPath } from '../../../lib/session-ended';
import { requestIdOfRequest } from '../../../lib/staff-context';
import { plainPage } from '../../../lib/status-page';

const LIST = '/audit-log';
// The filter keys of the export (the page keys with no limit and no cursor).
const FILTER_KEYS = new Set([
  'db',
  'from',
  'to',
  'actorId',
  'actorRole',
  'action',
  'objectType',
  'objectId',
  'source',
]);

function seeOther(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'no-store' },
  });
}

function plain(
  status: number,
  title: string,
  text: string | undefined,
  requestId: string,
): Response {
  return new Response(plainPage(title, text, requestId), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const badFilter = (): Response => plain(400, AUDIT_TEXT.heading, AUDIT_TEXT.badFilter, requestId);

  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some((key) => !FILTER_KEYS.has(key))) return badFilter();
  const page = readAuditPageQuery(params);
  if (page === null) return badFilter();
  const list = (notice?: string): string => {
    const query = auditLinkQuery(page, null);
    if (notice !== undefined) query.set('notice', notice);
    const text = queryText(query);
    return text === '' ? LIST : `${LIST}?${text}`;
  };

  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(list()));
  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const forward = {
    ip: client.ok ? client.ip : undefined,
    userAgent: request.headers.get('user-agent') ?? undefined,
    requestId,
  };

  const opened = await openAuditExport(token, forward, auditApiQuery(page), request.signal);
  switch (opened.status) {
    case 'ok':
      return new Response(opened.body, {
        status: 200,
        headers: {
          'Content-Type': opened.contentType,
          'Content-Disposition': opened.contentDisposition,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    case 'too_large':
      return seeOther(list('export-too-large'));
    case 'unavailable':
      return seeOther(list('export-failed'));
    case 'bad_request':
      return badFilter();
    case 'unauthorized':
      return seeOther(endedPath(list()));
    case 'forbidden':
      return plain(403, TEXT.noAccess, undefined, requestId);
    case 'not_found':
      return plain(404, AUDIT_TEXT.driveNotFound, undefined, requestId);
  }
}
