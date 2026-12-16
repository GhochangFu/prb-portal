// GET /helpdesk/candidates/<candidateId>/files/<driveCode>/<slot>: 1 file of a candidate for the
// helpdesk (R1-25 Task 12, planner decisions P9 and P14, design §12.1). proxy.ts checked the
// session (a request with no session goes to the sign-in page before this handler) and answers
// 405 for each method other than GET. The handler checks the session cookie again, then sends 1
// call to the link route of the admin group, which checks the permission for the drive, writes the
// audit event helpdesk.file_link_issued and gives a signed read link of 60 s. The answer is 303 to
// that link with Cache-Control: no-store, Referrer-Policy: no-referrer and an empty body. The link
// never goes into a page or a log line: each error answer is a plain page with a text of the
// console and the request ID (design §16). A path part of a bad form makes no call (400). HEAD,
// POST, PUT and DELETE give 405 here too: Next.js would answer HEAD with GET, and a HEAD must not
// make a link or an event (lead ruling 4).
import type { NextRequest } from 'next/server';
import { getHelpdeskFileLink } from '../../../../../../../lib/admin-api.server';
import { consoleTrustProxyHops } from '../../../../../../../lib/console-env';
import { HELPDESK_TEXT } from '../../../../../../../lib/messages';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../../../lib/request-info';
import { endedPath } from '../../../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../../../lib/staff-context';
import { plainPage } from '../../../../../../../lib/status-page';

type Params = { candidateId: string; driveCode: string; slot: string };

// The headers of each answer of the route.
const PRIVATE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, ...PRIVATE } });
}

function plain(status: number, title: string, requestId: string): Response {
  return new Response(plainPage(title, undefined, requestId), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...PRIVATE },
  });
}

function notAllowed(): Response {
  return new Response(null, { status: 405, headers: { Allow: 'GET', ...PRIVATE } });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Params> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const here = new URL(request.url).pathname;
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(here));
  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  if (!client.ok) return plain(400, HELPDESK_TEXT.fileAddressInvalid, requestId);
  const forward = {
    ip: client.ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
    requestId,
  };

  const loaded = await getHelpdeskFileLink(token, forward, await params);
  switch (loaded.status) {
    case 'ok':
      return seeOther(loaded.url);
    case 'unauthorized':
      return seeOther(endedPath(here));
    case 'bad_request':
      return plain(400, HELPDESK_TEXT.fileAddressInvalid, requestId);
    case 'forbidden':
      return plain(403, HELPDESK_TEXT.forbidden, requestId);
    case 'not_found':
      return plain(
        404,
        loaded.code === 'drive_not_found'
          ? HELPDESK_TEXT.fileDriveNotFound
          : HELPDESK_TEXT.fileNotFound,
        requestId,
      );
    case 'unavailable':
      return plain(503, HELPDESK_TEXT.fileUnavailable, requestId);
  }
}

export function HEAD(): Response {
  return notAllowed();
}

export function POST(): Response {
  return notAllowed();
}

export function PUT(): Response {
  return notAllowed();
}

export function DELETE(): Response {
  return notAllowed();
}
