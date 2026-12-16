// POST /drives/:code/versions/:version/act: the action forms of the drive configuration (R1-29,
// design §8.4) send here: prepare, approve, refuse, publish, and the re-check decision of a PRB
// admin. The handler checks the path, the session cookie, the action and the form token of that
// action (a token of another action is refused), sends 1 call to the admin group, and answers 303
// to the page with a notice of a closed list, or a plain page with no detail (design §16). No redirect target has a hash, an actor or a token. The
// console decides no permission: the admin group checks each call (and the Origin of the browser).
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  act,
  type DriveAction,
} from '../../../../../../lib/admin-api.server';
import {
  doneNotice,
  errorOf,
  isReasonNotice,
  noticeOf,
  reasonError,
  type DriveNotice,
} from '../../../../../../lib/drive-view';
import { formTokenOk } from '../../../../../../lib/form-token.server';
import { TEXT } from '../../../../../../lib/messages';
import { consoleTrustProxyHops } from '../../../../../../lib/console-env';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../../lib/request-info';
import { endedPath } from '../../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../../lib/staff-context';
import { plainPage } from '../../../../../../lib/status-page';

const ACTIONS: readonly DriveAction[] = [
  'prepare',
  'approve',
  'refuse',
  'publish',
  'recheck-approve',
  'recheck-refuse',
];
const CONTENT_HASH = /^[0-9a-f]{64}$/;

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

/** The text of a form field ('' when it has none or when it is a file). */
function field(form: FormData | null, name: string): string {
  const value = form?.get(name);
  return typeof value === 'string' ? value : '';
}

function isAction(value: string): value is DriveAction {
  return (ACTIONS as readonly string[]).includes(value);
}

// The body of the call: the hash of the page for approve, the reason for a refusal, and the
// reason of a re-check approval only when it is given.
function bodyOf(action: DriveAction, form: FormData | null): Record<string, string> | undefined {
  const reason = field(form, 'reason');
  switch (action) {
    case 'approve': {
      const contentHash = field(form, 'contentHash');
      return CONTENT_HASH.test(contentHash) ? { contentHash } : undefined;
    }
    case 'refuse':
    case 'recheck-refuse':
      return { reason };
    case 'recheck-approve':
      return reason === '' ? {} : { reason };
    case 'prepare':
    case 'publish':
      return {};
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string; version: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const notFound = (): Response =>
    plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'), requestId);
  const noAccess = (): Response => plain(403, TEXT.noAccess, undefined, requestId);

  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) return notFound();
  const page = `/drives/${code}/versions/${version}`;
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(page));

  const form = await request.formData().catch(() => null);
  const action = field(form, 'action');
  if (!isAction(action)) return notFound();
  // The token is bound to the action: the token of the approve form cannot send a refusal.
  if (!formTokenOk(token, code, version, action, form?.get('token'))) return noAccess();
  // The page of the form: a reason that is not valid goes back to it.
  const formPage = action.startsWith('recheck-') ? `${page}/recheck` : page;
  const withNotice = (notice: DriveNotice, target = page): Response =>
    seeOther(`${target}?notice=${notice}`);

  if (action === 'refuse' || action === 'recheck-refuse') {
    const error = reasonError(field(form, 'reason'));
    if (error !== null) return withNotice(error, formPage);
  }
  const body = bodyOf(action, form);
  if (body === undefined) return notFound();

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const answer = await act(
    token,
    {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
      origin: request.headers.get('origin'),
    },
    code,
    version,
    action,
    body,
  );
  if (!('status' in answer)) {
    return plain(503, TEXT.actionFailedTitle, TEXT.actionFailed, requestId);
  }
  const { status } = answer;
  if (status === 200) return withNotice(doneNotice(action, answer.body));
  if (status === 401) return seeOther(endedPath(page));
  // The body is read 1 time: the notice and the plain page of a 503 use the same error code.
  const failure = errorOf(answer.body);
  const known = noticeOf(status, failure);
  if (known !== null) {
    if (known.version !== undefined) {
      return seeOther(`${page}?notice=${known.notice}&v=${String(known.version)}`);
    }
    if (!isReasonNotice(known.notice)) return withNotice(known.notice);
    // A too long reason of the approval of a re-check shows at the field of the approval form.
    const tooLongApproval = action === 'recheck-approve' && known.notice === 'reason_too_long';
    return withNotice(tooLongApproval ? 'approval_reason_too_long' : known.notice, formPage);
  }
  if (status === 403) return noAccess();
  if (status === 404) return notFound();
  if (status === 503 && failure?.error === 'recheck_unavailable') {
    return plain(503, TEXT.recheckUnavailableTitle, TEXT.recheckUnavailable, requestId);
  }
  return plain(500, TEXT.actionFailedTitle, TEXT.actionFailed, requestId);
}
