// GET /master-data/export: the JSON file of the loader with the 5 area lists (R1-107). proxy.ts
// checked the session and master.read; the admin group checks master.read again and writes the
// export event before the first byte. The route sends 1 call and gives the body of the admin group
// with no change of a byte. A refusal goes back to /master-data with a notice of a closed list. No
// answer has a detail of the admin group (design §16).
import type { NextRequest } from 'next/server';
import { openMasterExport } from '../../../lib/admin-api.server';
import { consoleTrustProxyHops } from '../../../lib/console-env';
import type { MasterNoticeKey } from '../../../lib/master-view';
import { MASTER_TEXT } from '../../../lib/messages';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../lib/request-info';
import { endedPath } from '../../../lib/session-ended';
import { requestIdOfRequest } from '../../../lib/staff-context';
import { plainPage } from '../../../lib/status-page';

const PAGE = '/master-data';

function seeOther(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'no-store' },
  });
}

function withNotice(notice: MasterNoticeKey): Response {
  return seeOther(`${PAGE}?notice=${notice}`);
}

function plain(status: number, title: string, requestId: string): Response {
  return new Response(plainPage(title, undefined, requestId), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  if (new URL(request.url).searchParams.size > 0) {
    return plain(400, MASTER_TEXT.badExport, requestId);
  }
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(PAGE));
  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const forward = {
    ip: client.ok ? client.ip : undefined,
    userAgent: request.headers.get('user-agent') ?? undefined,
    requestId,
  };
  const opened = await openMasterExport({ token, forward }, request.signal);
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
    case 'load_first':
      return withNotice('load-first');
    case 'unavailable':
      return withNotice('export-failed');
    case 'unauthorized':
      return seeOther(endedPath(PAGE));
    case 'forbidden':
      return plain(403, MASTER_TEXT.noAccess, requestId);
  }
}
