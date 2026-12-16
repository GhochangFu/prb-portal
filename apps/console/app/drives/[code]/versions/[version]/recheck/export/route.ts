// GET /drives/:code/versions/:version/recheck/export?list=<list>: the CSV file of 1 full list of
// the newest re-check of a version (R1-55, design §8.4). proxy.ts checked the session; the admin
// group checks config.read and writes the audit event before the first byte. The route checks the
// path and the query (a bad value gives a plain page with no call to the admin group), sends 1
// call, and streams the body of the admin group with no buffer and no change of a byte. The route
// logs nothing of the body and no header value. No answer has a detail of the admin group (§16).
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  openRecheckExport,
  type RecheckExportList,
} from '../../../../../../../lib/admin-api.server';
import { DRIVE_TEXT, TEXT } from '../../../../../../../lib/messages';
import { consoleTrustProxyHops } from '../../../../../../../lib/console-env';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../../../lib/request-info';
import { endedPath } from '../../../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../../../lib/staff-context';
import { plainPage } from '../../../../../../../lib/status-page';

const LISTS: readonly RecheckExportList[] = ['not_eligible', 'fee_changes'];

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

// The list of the query: exactly the key `list`, 1 time, with a known value; else undefined.
function listOf(params: URLSearchParams): RecheckExportList | undefined {
  const keys = [...params.keys()];
  if (keys.length !== 1 || keys[0] !== 'list') return undefined;
  const value = params.get('list');
  return LISTS.find((list) => list === value);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string; version: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const notFound = (): Response =>
    plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'), requestId);
  const badLink = (): Response =>
    plain(400, DRIVE_TEXT.recheckDownloadBadLink, undefined, requestId);

  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) return notFound();
  const list = listOf(new URL(request.url).searchParams);
  if (list === undefined) return badLink();
  const page = `/drives/${code}/versions/${version}/recheck`;
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(page));
  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const forward = {
    ip: client.ok ? client.ip : undefined,
    userAgent: request.headers.get('user-agent') ?? undefined,
    requestId,
  };

  const opened = await openRecheckExport(token, forward, code, version, list, request.signal);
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
    case 'bad_request':
      return badLink();
    case 'unauthorized':
      return seeOther(endedPath(page));
    case 'forbidden':
      return plain(403, TEXT.noAccess, undefined, requestId);
    case 'not_found':
      return notFound();
    case 'unavailable':
      return plain(503, TEXT.actionFailedTitle, TEXT.actionFailed, requestId);
  }
}
