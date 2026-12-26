// POST /drives/:code/official-pdf/:uploadId/act (R1-131): the approve form and the remove form. As the
// act route of a version: the session cookie, the action and the token of the action, then 1 call to
// the admin group, and 303 to the page with a notice of a closed list, or a plain page with no detail.
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import { DRIVE_CODE } from '../../../../../../lib/admin-api.server';
import { consoleTrustProxyHops } from '../../../../../../lib/console-env';
import { TEXT } from '../../../../../../lib/messages';
import {
  PDF_ACTIONS,
  UPLOAD_ID,
  officialPdfPath,
  pdfNoticeOf,
  pdfNoticePath,
  removeReasonError,
  type PdfNotice,
} from '../../../../../../lib/official-pdf-view';
import { changeOfficialPdf, pdfTokenOk } from '../../../../../../lib/official-pdf.server';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../../lib/request-info';
import { endedPath } from '../../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../../lib/staff-context';
import { plainPage } from '../../../../../../lib/status-page';

function seeOther(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'no-store' },
  });
}

/** The text of a form field ('' when it has none or when it is a file). */
function field(form: FormData | null, name: string): string {
  const value = form?.get(name);
  return typeof value === 'string' ? value : '';
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string; uploadId: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const plain = (status: number, title: string, text?: string): Response =>
    new Response(plainPage(title, text, requestId), {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  const notFound = (): Response =>
    plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'));

  const { code, uploadId } = await params;
  if (!DRIVE_CODE.test(code) || !UPLOAD_ID.test(uploadId)) return notFound();
  const ended = (): Response => seeOther(endedPath(officialPdfPath(code)));
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return ended();

  const form = await request.formData().catch(() => null);
  const action = PDF_ACTIONS.find((known) => known === field(form, 'action'));
  if (action === undefined) return notFound();
  if (!pdfTokenOk(token, code, uploadId, action, form?.get('token'))) {
    return plain(403, TEXT.noAccess);
  }
  const withNotice = (notice: PdfNotice): Response =>
    seeOther(
      notice === 'reason_required' || notice === 'reason_too_long'
        ? pdfNoticePath(code, notice, uploadId)
        : pdfNoticePath(code, notice),
    );
  // The state that the person saw goes with the removal: the admin group refuses another one.
  const state = field(form, 'state');
  if (action === 'remove' && state !== 'waiting' && state !== 'public') return notFound();
  const reason = field(form, 'reason');
  const reasonError = action === 'remove' ? removeReasonError(reason) : null;
  if (reasonError !== null) return withNotice(reasonError);

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const answer = await changeOfficialPdf(
    token,
    {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
      origin: request.headers.get('origin'),
    },
    { code, uploadId },
    action,
    action === 'remove' ? { reason, state } : {},
  );
  if (!('status' in answer)) return plain(503, TEXT.actionFailedTitle, TEXT.actionFailed);
  const { status, body } = answer;
  if (status === 200) return withNotice(action === 'approve' ? 'approved' : 'removed');
  if (status === 401) return ended();
  const notice = pdfNoticeOf(body);
  if (notice !== null) return withNotice(notice);
  if (status === 403) return plain(403, TEXT.noAccess);
  if (status === 404) return notFound();
  return plain(500, TEXT.actionFailedTitle, TEXT.actionFailed);
}
