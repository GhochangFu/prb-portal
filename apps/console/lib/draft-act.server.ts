// The forms of the configuration drafts (R1-108) send to 2 routes: POST /drives/config-drafts/act
// (start) and POST /drives/config-drafts/:id/act (the parts and the discard). Both run draftAct, in
// the order of masterAct: the path, the session cookie, the action, the form token (a token of
// another session, draft or action is refused), the form, then 1 call to the admin group with only
// the fields of the action. A save that is not done answers with a plain page that has each typed
// value as text (decisions P6 and P17): no typed value goes to a URL or to the log. The console
// decides no permission: the admin group checks each call (and the Origin of the browser).
import 'server-only';
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import { actDraft, DRIVE_CODE, getDraft, VERSION_NUMBER, type JsonBody } from './admin-api.server';
import { consoleTrustProxyHops } from './console-env';
import { DRAFT_TEXT } from './draft-messages';
import {
  dateOfParts,
  DRAFT_ACTIONS,
  DRAFT_ID,
  draftFormErrors,
  draftOutcome,
  FEE_ROWS_MAX,
  fieldLabel,
  istStoredOf,
  numberOfText,
  POST_ROWS_MAX,
  postRowsOf,
  rowCountOf,
  rupeesToPaise,
  typedRows,
  type DraftAction,
  type DraftView,
} from './draft-view';
import { formatIstDateTime, reasonError } from './drive-view';
import { draftTokenOk } from './form-token.server';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from './request-info';
import { endedPath } from './session-ended';
import { requestIdOfRequest } from './staff-context';
import { plainPage, valuesPage } from './status-page';

const DRAFTS_PAGE = '/drives/config-drafts';
const REVISION = /^[1-9][0-9]{0,8}$/;

type Fields = Record<string, string>;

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

// The action of the form: `start` only with no draft, each other action only with a draft.
function actionOf(form: FormData | null, id: string | null): DraftAction | undefined {
  const action = DRAFT_ACTIONS.find((known) => known === field(form, 'action'));
  return (action === 'start') === (id === null) ? action : undefined;
}

const rowNames = (prefix: string, count: number, names: readonly string[]): string[] =>
  Array.from({ length: count }, (_, index) =>
    names.map((name) => `${prefix}-${String(index)}-${name}`),
  ).flat();

// The names of the fields of a form. The rows are read by index, never from the keys of the
// request. undefined: a count of rows that the form does not send.
function fieldNames(action: DraftAction, rows: string): string[] | undefined {
  switch (action) {
    case 'start':
      return ['drive', 'version', 'driveCode'];
    case 'names':
      return ['names-nameEn', 'names-nameBn', 'names-advertisementNo'];
    case 'dates':
      return [
        'dates-opensAt',
        'dates-closesAt',
        'dates-ageReferenceDate-day',
        'dates-ageReferenceDate-month',
        'dates-ageReferenceDate-year',
      ];
    case 'edit-window':
      return ['enabled', 'opensAt', 'closesAt', 'maxEdits'].map((name) => `edit-window-${name}`);
    case 'posts': {
      const count = rowCountOf(rows, 0, POST_ROWS_MAX);
      if (count === undefined) return undefined;
      const names = ['from', 'code', 'nameEn', 'nameBn', 'total'];
      return ['rows', 'step', ...rowNames('post', count, names)];
    }
    case 'fees': {
      const count = rowCountOf(rows, 1, FEE_ROWS_MAX);
      if (count === undefined) return undefined;
      const names = ['id', 'applicationFee', 'processingCharge'];
      return ['rows', 'fees-enabled', 'fees-chargePaise', ...rowNames('fee', count, names)];
    }
    case 'discard':
      return ['reason'];
  }
}

// The fields of the action, or undefined for a form that the console does not send: a text with
// U+0000, a bad hidden value or a choice with no answer.
function fieldsOf(action: DraftAction, form: FormData | null): Fields | undefined {
  const names = fieldNames(action, field(form, 'rows'));
  if (names === undefined) return undefined;
  const fields: Fields = {};
  for (const name of names) {
    const value = field(form, name);
    if (value.includes('\u0000')) return undefined;
    fields[name] = value;
  }
  const at = (name: string): string => fields[name] ?? '';
  const choice = (name: string): boolean => at(name) === 'true' || at(name) === 'false';
  let good = true;
  if (action === 'start') good = DRIVE_CODE.test(at('drive')) && VERSION_NUMBER.test(at('version'));
  if (action === 'edit-window') good = choice('edit-window-enabled');
  if (action === 'posts') good = postRowsOf(at) !== undefined;
  if (action === 'fees') good = choice('fees-enabled');
  return good ? fields : undefined;
}

// The body of the call, after draftFormErrors() gave no error.
function bodyOf(action: DraftAction, fields: Fields, revision: number): JsonBody {
  const at = (name: string): string => fields[name] ?? '';
  const paise = (name: string): number => {
    const amount = rupeesToPaise(at(name).trim());
    if (!amount.ok) throw new Error('bodyOf: an amount with a form error');
    return amount.paise;
  };
  switch (action) {
    case 'start':
      return {
        sourceDrive: at('drive'),
        sourceVersion: Number(at('version')),
        driveCode: at('driveCode'),
      };
    case 'names':
      return {
        revision,
        part: 'names',
        names: {
          nameEn: at('names-nameEn'),
          nameBn: at('names-nameBn'),
          advertisementNo: at('names-advertisementNo'),
        },
      };
    case 'dates':
      return {
        revision,
        part: 'dates',
        dates: {
          opensAt: istStoredOf(at('dates-opensAt')),
          closesAt: istStoredOf(at('dates-closesAt')),
          ageReferenceDate: dateOfParts(
            at('dates-ageReferenceDate-day'),
            at('dates-ageReferenceDate-month'),
            at('dates-ageReferenceDate-year'),
          ),
        },
      };
    case 'edit-window': {
      const maxEdits = numberOfText(at('edit-window-maxEdits'));
      const editWindow = {
        opensAt: istStoredOf(at('edit-window-opensAt')),
        closesAt: istStoredOf(at('edit-window-closesAt')),
        maxEdits: maxEdits.ok ? maxEdits.value : null,
      };
      const enabled = at('edit-window-enabled') === 'true';
      return { revision, part: 'editWindow', editWindow: enabled ? editWindow : null };
    }
    case 'posts':
      return {
        revision,
        part: 'posts',
        posts: (postRowsOf(at) ?? []).map(({ from, code, nameEn, nameBn, total }) => ({
          from,
          code,
          nameEn,
          nameBn,
          total,
        })),
      };
    case 'fees':
      return {
        revision,
        part: 'fees',
        fees: {
          esahaj: {
            enabled: at('fees-enabled') === 'true',
            chargePaise: paise('fees-chargePaise'),
          },
          rows: Array.from({ length: Number(at('rows')) }, (_, index) => ({
            id: at(`fee-${String(index)}-id`),
            applicationFee: paise(`fee-${String(index)}-applicationFee`),
            processingCharge: paise(`fee-${String(index)}-processingCharge`),
          })),
        },
      };
    case 'discard':
      return { revision, reason: at('reason') };
  }
}

/** The answer to a form of the start page (pathId null) or of a draft. */
export async function draftAct(request: NextRequest, pathId: string | null): Promise<Response> {
  const requestId = requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID();
  const html = (status: number, text: string): Response =>
    new Response(text, {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  const plain = (status: number, title: string, text?: string): Response =>
    html(status, plainPage(title, text, requestId));
  const noPage = (): Response =>
    plain(404, t('en', 'error.notFoundTitle'), t('en', 'error.notFoundBody'));

  if (pathId !== null && !DRAFT_ID.test(pathId)) return noPage();
  const id = pathId === null ? null : pathId.toLowerCase();
  const page = id === null ? DRAFTS_PAGE : `${DRAFTS_PAGE}/${id}`;
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(endedPath(page));

  const form = await request.formData().catch(() => null);
  const action = actionOf(form, id);
  if (action === undefined) return noPage();
  if (!draftTokenOk(token, id, action, form?.get('token'))) return plain(403, DRAFT_TEXT.noAccess);

  const revision = field(form, 'revision');
  const fields = fieldsOf(action, form);
  if (fields === undefined || (action !== 'start' && !REVISION.test(revision))) {
    return plain(400, DRAFT_TEXT.badRequest);
  }

  // The plain page with each typed value, and the link back to the form.
  const values = (
    status: number,
    title: string,
    lead: string,
    draft: DraftView | null = null,
    errors: { label: string; text: string }[] = [],
  ): Response =>
    html(
      status,
      valuesPage({
        title,
        lead,
        errors,
        rows: typedRows(action, fields, draft?.basic ?? null),
        back: {
          href: action === 'discard' ? `${page}/discard` : `${page}#${action}`,
          text: DRAFT_TEXT.backToDraft,
        },
        requestId,
      }),
    );

  const formErrors: { label: string; text: string }[] = draftFormErrors(action, fields).map(
    ({ field: name, error }) => ({
      label: fieldLabel(name),
      text: DRAFT_TEXT.formErrors[error],
    }),
  );
  if (action === 'discard') {
    const error = reasonError(fields.reason ?? '');
    if (error === 'reason_required') return seeOther(`${page}/discard?error=${error}`);
    if (error !== null) {
      formErrors.push({ label: DRAFT_TEXT.reason, text: DRAFT_TEXT.reasonErrors[error] });
    }
  }
  if (formErrors.length > 0) {
    return values(422, DRAFT_TEXT.formRefusedTitle, DRAFT_TEXT.formRefused, null, formErrors);
  }

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  const forward = {
    ip: client.ok ? client.ip : undefined,
    userAgent: request.headers.get('user-agent') ?? undefined,
    requestId,
  };
  const answer = await actDraft({ id, action }, bodyOf(action, fields, Number(revision)), {
    token,
    forward: { ...forward, origin: request.headers.get('origin') },
  });
  const outcome = draftOutcome(action, answer);
  switch (outcome.kind) {
    case 'open':
      return seeOther(`${DRAFTS_PAGE}/${outcome.id}?notice=${outcome.notice}`);
    case 'start-error': {
      // The hidden source only: the typed drive code never goes into the URL.
      const { drive = '', version = '' } = fields;
      const query = new URLSearchParams({ drive, version, error: outcome.error });
      return seeOther(`${DRAFTS_PAGE}/new?${query.toString()}`);
    }
    case 'notice':
      if (outcome.notice === 'discarded') return seeOther(`${DRAFTS_PAGE}?notice=discarded`);
      if (outcome.notice === 'closed') return seeOther(`${page}?notice=closed`);
      return seeOther(`${page}?notice=${outcome.notice}&check=1#${action}`);
    case 'conflict': {
      const loaded = id === null ? undefined : await getDraft(token, forward, id);
      // The typed values stay on the page also when the draft cannot be read now.
      if (loaded?.status !== 'ok') {
        return values(409, DRAFT_TEXT.conflictTitle, DRAFT_TEXT.conflictUnknown);
      }
      const { updatedBy, updatedAt } = loaded.value;
      const name = updatedBy.name === '' ? DRAFT_TEXT.unknownPerson : updatedBy.name;
      const lead = DRAFT_TEXT.conflict(name, formatIstDateTime(updatedAt));
      return values(409, DRAFT_TEXT.conflictTitle, lead, loaded.value);
    }
    case 'refused':
      return values(422, DRAFT_TEXT.saveRefusedTitle, DRAFT_TEXT.saveRefused);
    case 'session-ended':
      return seeOther(endedPath(page));
    case 'no-access':
      return plain(403, DRAFT_TEXT.noAccess);
    case 'not-found':
      return plain(404, DRAFT_TEXT.notFound);
    case 'failed':
      return plain(outcome.status, DRAFT_TEXT.actionFailedTitle, DRAFT_TEXT.actionFailed);
  }
}
