// The change forms of the master data (R1-107) send to 2 routes: POST /master-data/:list/act (add)
// and POST /master-data/:list/:code/act (names, active, unit). Both run masterAct: it checks the
// path, the session cookie and the form token (a token of another session, list, row or action is
// refused), then the values, sends 1 call to the admin group with only the fields of the action, and
// answers 303 to a page with a notice or a form error of a closed list, or a plain page with no
// detail (design §16). The console decides no permission: the admin group checks each call (and the
// Origin of the browser). Nothing of the form goes to the log, and the reason never goes to a URL.
import 'server-only';
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import { actMaster } from './admin-api.server';
import { consoleTrustProxyHops } from './console-env';
import { masterTokenOk } from './form-token.server';
import {
  addValuesOf,
  hasNul,
  MASTER_LIST_META,
  masterFormErrors,
  masterListOf,
  masterOutcome,
  masterRowHref,
  type MasterAction,
  type MasterFormErrorCode,
  type MasterListKey,
} from './master-view';
import { MASTER_TEXT } from './messages';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from './request-info';
import { endedPath } from './session-ended';
import { requestIdOfRequest } from './staff-context';
import { plainPage } from './status-page';

// The form of the version of a row (MASTER_VERSION_PATTERN of @prb/profile).
const VERSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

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

function fieldsOf(form: FormData | null) {
  return {
    code: field(form, 'code'),
    parent: field(form, 'parent'),
    unit: field(form, 'unit'),
    nameEn: field(form, 'nameEn'),
    nameBn: field(form, 'nameBn'),
    reason: field(form, 'reason'),
    version: field(form, 'version'),
    active: field(form, 'active'),
  };
}
type Fields = ReturnType<typeof fieldsOf>;

// The action of the form: the add for a list, else the action of the field `action` that the row
// has (only a police station has a commissionerate).
function actionOf(
  list: MasterListKey,
  code: string | null,
  form: FormData | null,
): MasterAction | undefined {
  if (code === null) return 'add';
  const action = field(form, 'action');
  if (action === 'names' || action === 'active') return action;
  return action === 'unit' && MASTER_LIST_META[list].hasUnit ? action : undefined;
}

// true for a value that no form of the console sends: a text with U+0000, a version of a bad form,
// or an `active` that is not a boolean.
function malformed(action: MasterAction, fields: Fields): boolean {
  if ([fields.nameEn, fields.nameBn, fields.reason].some(hasNul)) return true;
  if (action === 'add') return false;
  if (!VERSION.test(fields.version)) return true;
  return action === 'active' && fields.active !== 'true' && fields.active !== 'false';
}

// The body of the call: only the fields of the action and of the list. No commissionerate: null.
function bodyOf(
  list: MasterListKey,
  action: MasterAction,
  fields: Fields,
): Record<string, string | boolean | null> {
  const { nameEn, nameBn, version, reason } = fields;
  const commissionerate = fields.unit === '' ? null : fields.unit;
  const { parent, hasUnit } = MASTER_LIST_META[list];
  switch (action) {
    case 'add':
      return {
        code: fields.code,
        ...(parent === null ? {} : { parent: fields.parent }),
        ...(hasUnit ? { commissionerate } : {}),
        nameEn,
        nameBn,
        reason,
      };
    case 'names':
      return { nameEn, nameBn, version, reason };
    case 'active':
      return { active: fields.active === 'true', version, reason };
    case 'unit':
      return { commissionerate, version, reason };
  }
}

/** The answer to a change form of a list (pathCode null: the add) or of a row. */
export async function masterAct(
  request: NextRequest,
  pathList: string,
  pathCode: string | null,
): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const plain = (status: number, title: string, text?: string): Response =>
    new Response(plainPage(title, text, requestId), {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  const noPage = (): Response =>
    plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'));

  const list = masterListOf(pathList);
  if (list === undefined) return noPage();
  if (pathCode !== null && !MASTER_LIST_META[list].codePattern.test(pathCode)) return noPage();
  const page = pathCode === null ? `/master-data/${list}/new` : masterRowHref(list, pathCode);
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(page));

  const form = await request.formData().catch(() => null);
  const action = actionOf(list, pathCode, form);
  if (action === undefined) return noPage();
  if (!masterTokenOk(token, list, pathCode, action, form?.get('token'))) {
    return plain(403, MASTER_TEXT.noAccess);
  }

  const fields = fieldsOf(form);
  if (malformed(action, fields)) return plain(400, MASTER_TEXT.badRequest);
  // The page of the form with the errors; the add form also gets its typed values (P16).
  const formError = (errors: readonly MasterFormErrorCode[]): Response => {
    const query = new URLSearchParams({ form: action });
    for (const error of errors) query.append('error', error);
    if (action === 'add') {
      for (const [key, value] of Object.entries(addValuesOf({ ...fields }))) {
        if (value !== '') query.append(key, String(value));
      }
    }
    return seeOther(`${action === 'active' ? `${page}/active` : page}?${query.toString()}`);
  };
  const errors = masterFormErrors(list, action, fields);
  if (errors.length > 0) return formError(errors);

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const answer = await actMaster({ list, code: pathCode, action }, bodyOf(list, action, fields), {
    token,
    forward: {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId,
      origin: request.headers.get('origin'),
    },
  });
  const outcome = masterOutcome(action, answer);
  switch (outcome.kind) {
    case 'notice': {
      // An add opens the new row. No active row of West Bengal: the first page has the way out.
      const row = masterRowHref(list, pathCode ?? fields.code);
      const target = outcome.notice === 'load-first' ? '/master-data' : row;
      return seeOther(`${target}?notice=${outcome.notice}`);
    }
    case 'form-error':
      return formError([outcome.error]);
    case 'session-ended':
      return seeOther(endedPath(page));
    case 'no-access':
      return plain(403, MASTER_TEXT.noAccess);
    case 'not-found':
      return plain(404, MASTER_TEXT.notFound);
    case 'failed':
      return plain(outcome.status, MASTER_TEXT.actionFailedTitle, MASTER_TEXT.actionFailed);
  }
}
