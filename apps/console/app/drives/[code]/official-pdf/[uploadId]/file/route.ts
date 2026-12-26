// GET /drives/:code/official-pdf/:uploadId/file (R1-131): 303 to a signed link of 60 s, as the file
// route of the helpdesk. The admin group checks the permission and writes the audit event. The link
// goes into no page and no log line. HEAD gives 405: Next.js would answer it with GET, and a HEAD must
// not make a link or an event.
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import { consoleTrustProxyHops } from '../../../../../../lib/console-env';
import { TEXT } from '../../../../../../lib/messages';
import { PDF_TEXT } from '../../../../../../lib/official-pdf-view';
import { getOfficialPdfLink } from '../../../../../../lib/official-pdf.server';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../../lib/request-info';
import { endedPath } from '../../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../../lib/staff-context';
import { plainPage } from '../../../../../../lib/status-page';

const PRIVATE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, ...PRIVATE } });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string; uploadId: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const plain = (status: number, title: string, text?: string): Response =>
    new Response(plainPage(title, text, requestId), {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...PRIVATE },
    });
  const ended = (): Response => seeOther(endedPath(new URL(request.url).pathname));
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return ended();
  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const link = await getOfficialPdfLink(
    token,
    {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
    },
    await params,
  );
  switch (link.status) {
    case 'ok':
      return seeOther(link.value);
    case 'unauthorized':
      return ended();
    case 'forbidden':
      return plain(403, TEXT.noAccess);
    case 'not_found':
      return plain(404, PDF_TEXT.fileNotFound, t('en', 'error.notFoundBody'));
    case 'unavailable':
      return plain(503, PDF_TEXT.fileUnavailable);
  }
}

export function HEAD(): Response {
  return new Response(null, { status: 405, headers: { Allow: 'GET', ...PRIVATE } });
}
