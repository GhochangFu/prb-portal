// GET /drives/:code/versions/:version/files/:name: 1 of the 3 files of a recorded version for git
// (R1-108, owner answer Q3 (a)). proxy.ts checked the session; the admin group checks config.read
// and writes the audit event before the first byte. The route checks the path (a bad value gives a
// plain page with no call to the admin group), sends 1 call, and streams the body with no change of
// a byte. The route logs nothing of the body. No answer has a detail of the admin group (§16).
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  openVersionFile,
} from '../../../../../../../lib/admin-api.server';
import { consoleTrustProxyHops } from '../../../../../../../lib/console-env';
import { VERSION_FILES } from '../../../../../../../lib/drive-view';
import { DRIVE_TEXT, TEXT } from '../../../../../../../lib/messages';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../../../lib/request-info';
import { endedPath } from '../../../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../../../lib/staff-context';
import { plainPage } from '../../../../../../../lib/status-page';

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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string; version: string; name: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const { code, version, name } = await params;
  const file = VERSION_FILES.find((known) => known === name);
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version) || file === undefined) {
    return plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'), requestId);
  }
  const page = `/drives/${code}/versions/${version}`;
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(page));
  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const forward = {
    ip: client.ok ? client.ip : undefined,
    userAgent: request.headers.get('user-agent') ?? undefined,
    requestId,
  };

  const opened = await openVersionFile(token, forward, code, version, file, request.signal);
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
    case 'unauthorized':
      return seeOther(endedPath(page));
    case 'forbidden':
      return plain(403, TEXT.noAccess, undefined, requestId);
    case 'bad_request':
    case 'not_found':
      return plain(404, DRIVE_TEXT.fileNotFoundTitle, DRIVE_TEXT.fileNotFound, requestId);
    case 'unavailable':
      return plain(503, TEXT.actionFailedTitle, TEXT.actionFailed, requestId);
  }
}
