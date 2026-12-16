// POST /holds/:drive/:id/act: the decision form of a held application sends here (R1-68, design §7,
// owner answer OQ10). The handler checks the path, the session cookie and the form token (a token
// of another session, drive or hold is refused), checks the decision and the reason before the
// call, sends 1 call to the admin group with only { decision, reason }, and answers 303 to the hold
// page with a notice or a form error of a closed list, or a plain page with no detail (design §16).
// The console decides no permission: the admin group checks each call (and the Origin of the
// browser). The handler logs nothing of the form.
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import { actHold, DRIVE_CODE } from '../../../../../lib/admin-api.server';
import { consoleTrustProxyHops } from '../../../../../lib/console-env';
import { holdTokenOk } from '../../../../../lib/form-token.server';
import {
  HOLD_ID,
  holdFormErrors,
  holdHref,
  holdOutcome,
  type HoldDecision,
  type HoldFormError,
} from '../../../../../lib/hold-view';
import { HOLD_TEXT } from '../../../../../lib/messages';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../../lib/request-info';
import { endedPath } from '../../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../../lib/staff-context';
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
  { params }: { params: Promise<{ drive: string; id: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const notFound = (): Response =>
    plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'), requestId);
  const noAccess = (): Response => plain(403, HOLD_TEXT.noAccess, undefined, requestId);

  const { drive, id: pathId } = await params;
  if (!DRIVE_CODE.test(drive) || !HOLD_ID.test(pathId)) return notFound();
  const id = pathId.toLowerCase();
  const page = holdHref(drive, id);
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(page));

  const form = await request.formData().catch(() => null);
  // The token is bound to the session, the drive and the hold.
  if (!holdTokenOk(token, drive, id, form?.get('token'))) return noAccess();

  const formError = (errors: readonly HoldFormError[]): Response => {
    const query: [string, string][] = [['form', 'decision']];
    for (const error of errors) query.push(['error', error]);
    return seeOther(`${page}?${new URLSearchParams(query).toString()}`);
  };
  const decision = field(form, 'decision');
  const reason = field(form, 'reason');
  const errors = holdFormErrors(decision, reason);
  if (errors.length > 0) return formError(errors);
  // holdFormErrors accepted the decision: a value of the closed list.
  const chosen = decision as HoldDecision;

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const answer = await actHold(
    token,
    {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
      origin: request.headers.get('origin'),
    },
    drive,
    id,
    { decision: chosen, reason },
  );
  const outcome = holdOutcome(chosen, answer);
  switch (outcome.kind) {
    case 'notice':
      return seeOther(`${page}?notice=${outcome.notice}`);
    case 'form-error':
      return formError([outcome.error]);
    case 'session-ended':
      return seeOther(endedPath(page));
    case 'no-access':
      return noAccess();
    case 'not-found':
      return plain(404, HOLD_TEXT.notFound, undefined, requestId);
    case 'failed':
      return plain(
        'network' in answer || NO_ANSWER.has(answer.status) ? 503 : 500,
        HOLD_TEXT.actionFailedTitle,
        HOLD_TEXT.actionFailed,
        requestId,
      );
  }
}
