// POST /staff/:id/:action/act: the form of 1 change of a staff account sends here (R1-106, design
// §10 and §16). The handler checks the path, the session cookie and the form token (a token of
// another session, account, action or grant is refused), checks the fields before the call, sends 1
// call to the admin group with only the fields of the change, and answers 303 to the account page
// (a notice or a refusal) or to the confirmation page (a form error), each a key of a closed list,
// or a plain page with no detail. The console decides no permission: the admin group checks each
// call (and the Origin of the browser). The handler logs nothing of the form, and no URL has the
// reason.
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import { actStaff } from '../../../../../lib/admin-api.server';
import { consoleTrustProxyHops } from '../../../../../lib/console-env';
import { staffTokenOk } from '../../../../../lib/form-token.server';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../lib/request-info';
import { endedPath } from '../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../lib/staff-context';
import { STAFF_TEXT } from '../../../../../lib/staff-text';
import {
  STAFF_ID,
  endsSessionsAgain,
  isStaffAction,
  scopeFields,
  staffActionHref,
  staffHref,
  staffOutcome,
  staffRequest,
  type StaffFormError,
} from '../../../../../lib/staff-view';
import { plainPage } from '../../../../../lib/status-page';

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

// The statuses of a gateway in front of the admin group when the admin group does not answer.
const NO_ANSWER = new Set([502, 503, 504]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; action: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const noAccess = (): Response => plain(403, STAFF_TEXT.noAccess, undefined, requestId);

  const { id: pathId, action } = await params;
  if (!STAFF_ID.test(pathId) || !isStaffAction(action)) {
    return plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'), requestId);
  }
  const id = pathId.toLowerCase();
  const page = staffHref(id);
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(page));

  const form = await request.formData().catch(() => null);
  // The token is bound to the session, the account, the action and, for a revoke, the grant.
  const grant = action === 'revoke' ? field(form, 'grant').toLowerCase() : undefined;
  if (!staffTokenOk(token, id, action, grant, form?.get('token'))) return noAccess();

  const code = field(form, 'code');
  const formError = (errors: readonly StaffFormError[]): Response => {
    const url = staffActionHref(id, action, {
      // Only a known permission goes into the URL.
      ...(action === 'grant' && scopeFields(code) !== null ? { code } : {}),
      ...(grant === undefined ? {} : { grant }),
    });
    const query = new URLSearchParams(errors.map((error) => ['error', error])).toString();
    return seeOther(`${url}${url.includes('?') ? '&' : '?'}${query}`);
  };
  const checked = staffRequest(action, {
    reason: field(form, 'reason'),
    role: field(form, 'role'),
    code,
    drive: field(form, 'drive'),
    board: field(form, 'board'),
    venue: field(form, 'venue'),
  });
  if (!checked.ok) return formError(checked.errors);

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const answer = await actStaff(
    token,
    {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
      origin: request.headers.get('origin'),
    },
    id,
    action,
    checked.body,
    grant,
  );
  const outcome = staffOutcome(action, answer);
  switch (outcome.kind) {
    case 'notice':
      return seeOther(`${page}?notice=${outcome.notice}`);
    case 'refused':
      return seeOther(`${page}?refusal=${outcome.refusal}`);
    case 'form-error':
      return formError([outcome.error]);
    case 'session-ended':
      return seeOther(endedPath(page));
    case 'no-access':
      return noAccess();
    case 'not-found':
      return plain(404, STAFF_TEXT.notFound, undefined, requestId);
    case 'failed':
      return plain(
        'network' in answer || NO_ANSWER.has(answer.status) ? 503 : 500,
        STAFF_TEXT.actionFailedTitle,
        endsSessionsAgain(action) ? STAFF_TEXT.actionFailedAgain : STAFF_TEXT.actionFailed,
        requestId,
      );
  }
}
