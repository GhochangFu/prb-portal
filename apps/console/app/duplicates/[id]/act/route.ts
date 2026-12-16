// POST /duplicates/:id/act: the action forms of the pair page (R1-26, design §7) send here: the
// confirm, the refusal, and the unlink of a confirmed pair (R1-50). The handler checks the path,
// the session cookie, the action and the form token of that action (a token of another action, of
// another entry or of another session is refused), checks the reason (and that the reason code of
// an unlink is not empty) before the call, sends 1 call to the admin group with only the fields of
// the action, and answers 303 to the pair page with a notice or a form error of a closed list, or
// a plain page with no detail (design §16). Each 303 keeps the filters of the queue (owner review
// fix 3): the hidden fields status, drive, age and cursor are parsed again (queueState) and only
// the parsed values go into the query of the pair page; a value that is not valid is dropped. They
// are not part of what the form token authorizes. The console decides no permission: the admin group
// checks each call (and the Origin of the browser). The handler logs nothing of the form.
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import { actDuplicate } from '../../../../lib/admin-api.server';
import {
  DUPLICATE_ACTIONS,
  ENTRY_ID,
  QUEUE_KEYS,
  duplicateNotice,
  queueFields,
  queueState,
  reasonError,
  type DuplicateAction,
  type FormErrorCode,
} from '../../../../lib/duplicate-view';
import { duplicateTokenOk } from '../../../../lib/form-token.server';
import { consoleTrustProxyHops } from '../../../../lib/console-env';
import { DUPLICATE_TEXT } from '../../../../lib/messages';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from '../../../../lib/request-info';
import { endedPath } from '../../../../lib/session-ended';
import { requestIdOfRequest } from '../../../../lib/staff-context';
import { plainPage } from '../../../../lib/status-page';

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

// The queue fields of the form: only the parsed values (queueState), in the order of queueHref.
// A key given 2 times or as a file is dropped.
function queueOf(form: FormData | null): [string, string][] {
  const params: Record<string, string | string[]> = {};
  for (const key of QUEUE_KEYS) {
    // A file is the text '' (no value).
    const values = (form?.getAll(key) ?? []).map((value) =>
      typeof value === 'string' ? value : '',
    );
    if (values.length > 0) params[key] = values.length === 1 ? (values[0] ?? '') : values;
  }
  return queueFields(queueState(params));
}

function isAction(value: string): value is DuplicateAction {
  return (DUPLICATE_ACTIONS as readonly string[]).includes(value);
}

// The checks before the call (planner decisions D13 and D14), in the order of the fields: an empty
// reason code of an unlink (the admin group checks the list), then the reason.
function errorsOf(action: DuplicateAction, reasonCode: string, reason: string): FormErrorCode[] {
  const errors: FormErrorCode[] = [];
  if (action === 'unlink' && reasonCode.trim() === '') errors.push('reason_code_invalid');
  const error = reasonError(reason);
  if (error !== null) errors.push(error);
  return errors;
}

// The body of the call: only the fields of the action.
function bodyOf(
  action: DuplicateAction,
  reasonCode: string,
  reason: string,
): Record<string, string> {
  switch (action) {
    case 'confirm':
      return { decision: 'duplicate', reason };
    case 'refuse':
      return { decision: 'not_duplicate', reason };
    case 'unlink':
      return { reasonCode, reason };
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const notFound = (): Response =>
    plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'), requestId);
  const noAccess = (): Response => plain(403, DUPLICATE_TEXT.noAccess, undefined, requestId);

  const { id: pathId } = await params;
  if (!ENTRY_ID.test(pathId)) return notFound();
  const id = pathId.toLowerCase();
  const page = `/duplicates/${id}`;
  const form = await request.formData().catch(() => null);
  const queue = queueOf(form);
  // The pair page with the query (the notice or the form error first), then the queue fields.
  const pageWith = (first: [string, string][]): string => {
    const query = new URLSearchParams([...first, ...queue]).toString();
    return query === '' ? page : `${page}?${query}`;
  };
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(pageWith([])));

  const action = field(form, 'action');
  if (!isAction(action)) return notFound();
  // The token is bound to the session, the entry and the action.
  if (!duplicateTokenOk(token, id, action, form?.get('token'))) return noAccess();

  const formError = (errors: readonly FormErrorCode[]): Response => {
    const first: [string, string][] = [['form', action]];
    for (const error of errors) first.push(['error', error]);
    return seeOther(pageWith(first));
  };
  const reasonCode = field(form, 'reasonCode');
  const reason = field(form, 'reason');
  const errors = errorsOf(action, reasonCode, reason);
  if (errors.length > 0) return formError(errors);

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const answer = await actDuplicate(
    token,
    {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
      origin: request.headers.get('origin'),
    },
    id,
    action,
    bodyOf(action, reasonCode, reason),
  );
  const outcome = duplicateNotice(action, answer);
  switch (outcome.kind) {
    case 'notice':
      return seeOther(pageWith([['notice', outcome.notice]]));
    case 'form-error':
      return formError([outcome.error]);
    case 'session-ended':
      return seeOther(endedPath(pageWith([])));
    case 'no-access':
      return noAccess();
    case 'not-found':
      return plain(404, DUPLICATE_TEXT.notFound, undefined, requestId);
    case 'failed':
      return plain(
        'network' in answer || NO_ANSWER.has(answer.status) ? 503 : 500,
        DUPLICATE_TEXT.actionFailedTitle,
        DUPLICATE_TEXT.actionFailed,
        requestId,
      );
  }
}
