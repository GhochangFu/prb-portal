// The forms of the configuration drafts (R1-108) send to 2 routes: POST /drives/config-drafts/act
// (start) and POST /drives/config-drafts/:id/act (each change of a draft). Both run draftAct, in
// the order of masterAct: the path, the session cookie, the action, the form token (a token of
// another session, draft or action is refused), the form, then 1 call to the admin group with only
// the fields of the action. A save that is not done answers with a plain page that has each typed
// value as text (decisions P6 and P17): no typed value goes to a URL or to the log. The console
// decides no permission: the admin group checks each call (and the Origin of the browser).
import 'server-only';
import { t } from '@prb/ui';
import type { NextRequest } from 'next/server';
import {
  actDraft,
  DRIVE_CODE,
  getDraft,
  getDraftMatrix,
  VERSION_NUMBER,
  type JsonBody,
} from './admin-api.server';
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
  type DraftOutcome,
  type DraftView,
} from './draft-view';
import { formatIstDateTime, reasonError } from './drive-view';
import { draftTokenOk } from './form-token.server';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from './request-info';
import { endedPath } from './session-ended';
import {
  kindRowsAfter,
  seatFormErrors,
  seatFormOf,
  seatInputOf,
  seatRows,
  type DraftSeatMatrix,
  type SeatForm,
} from './seat-form';
import { sendAct } from './send-act.server';
import { requestIdOfRequest } from './staff-context';
import { plainPage, valuesPage, type ValuesPageInput } from './status-page';

const DRAFTS_PAGE = '/drives/config-drafts';
const REVISION = /^[1-9][0-9]{0,8}$/;

// The most results of 1 accept, and the longest ID of a test candidate (as the admin group).
const RESULTS_MAX = 1000;
const RESULT_ID_MAX = 64;
// The pages of the actions that have one of their own. Each other action is on the page of the draft.
const ACTION_PAGE: Partial<Record<DraftAction, string>> = {
  'seat-matrix': '/seat-matrix',
  accept: '/results',
  send: '/send',
  discard: '/discard',
};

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
    case 'seat-matrix': // seatFormOf() reads the matrix.
    case 'next-version':
      return [];
    case 'accept':
      return ['step', 'reason'];
    case 'send':
      return ['reason', 'code'];
    case 'cancel':
      return ['requestId'];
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
  if (action === 'accept') good = at('step') === 'selected' || at('step') === 'all';
  if (action === 'cancel') good = DRAFT_ID.test(at('requestId'));
  return good ? fields : undefined;
}

// The results of an accept: the marked ones, or each result that the page showed. undefined: a list
// that the page does not send. An empty list is an error of the form.
function resultIdsOf(form: FormData | null, step: string | undefined): string[] | undefined {
  const ids = form?.getAll(step === 'all' ? 'shown' : 'id') ?? [];
  const good = ids.every(
    (value): value is string =>
      typeof value === 'string' &&
      value !== '' &&
      value.length <= RESULT_ID_MAX &&
      !value.includes('\u0000'),
  );
  return good && ids.length <= RESULTS_MAX && new Set(ids).size === ids.length ? ids : undefined;
}

// The reason of an accept or of a send as the admin group counts it: a line break or another
// control character is 1 space (rule R24). The call has the reason as typed.
const oneLine = (reason: string): string => reason.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();

// The parts of a form that are not 1 text for each name.
interface Lists {
  seats: SeatForm | undefined;
  results: string[];
}

// The body of the call, after the checks of the form gave no error.
function bodyOf(action: DraftAction, fields: Fields, lists: Lists, revision: number): JsonBody {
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
    case 'seat-matrix':
      if (lists.seats === undefined) throw new Error('bodyOf: no seat matrix');
      return { revision, ...seatInputOf(lists.seats) };
    case 'accept':
      return { revision, reason: at('reason'), candidateIds: lists.results };
    case 'cancel':
      return { requestId: at('requestId') };
    case 'next-version':
      return { revision };
    case 'send': // The code is not of this body: sendAct() uses it.
    case 'discard':
      return { revision, reason: at('reason') };
  }
}

// The place of a saved change, with the note. The check of a changed part is open there.
function savedPlace(page: string, action: DraftAction, notice: string, rows?: number): string {
  switch (action) {
    case 'seat-matrix': {
      const more = rows === undefined ? '' : `&rows=${String(rows)}`;
      return `${page}/seat-matrix?notice=${notice}${more}&check=1#${action}`;
    }
    case 'accept':
      return `${page}/results?notice=${notice}`;
    case 'send':
    case 'cancel':
    case 'next-version':
      return `${page}?notice=${notice}`;
    default:
      return `${page}?notice=${notice}&check=1#${action}`;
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
  const seats = action === 'seat-matrix' && form !== null ? seatFormOf(form) : undefined;
  const results = action === 'accept' ? resultIdsOf(form, fields?.step) : [];
  // The start has no revision, and a cancel names its request.
  const noRevision = action === 'start' || action === 'cancel';
  if (
    fields === undefined ||
    results === undefined ||
    (action === 'seat-matrix' && seats === undefined) ||
    (!noRevision && !REVISION.test(revision))
  ) {
    return plain(400, DRAFT_TEXT.badRequest);
  }
  if (action === 'accept') fields.results = results.join(', ');
  const ownPage = `${page}${ACTION_PAGE[action] ?? ''}`;

  // The plain page with each typed value, and the link back to the form.
  const values = (
    status: number,
    title: string,
    lead: string,
    draft: DraftView | null = null,
    errors: { label: string; text: string }[] = [],
    more: { matrix?: DraftSeatMatrix | null; retry?: ValuesPageInput['retry'] } = {},
  ): Response =>
    html(
      status,
      valuesPage({
        title,
        lead,
        errors,
        rows:
          seats === undefined
            ? typedRows(action, fields, draft?.basic ?? null)
            : seatRows(seats, more.matrix ?? null),
        back: {
          href: ownPage === page || action === 'seat-matrix' ? `${ownPage}#${action}` : ownPage,
          text: DRAFT_TEXT.backToDraft,
        },
        ...(more.retry === undefined ? {} : { retry: more.retry }),
        requestId,
      }),
    );

  const formErrors: { label: string; text: string }[] = draftFormErrors(action, fields).map(
    ({ field: name, error }) => ({
      label: fieldLabel(name),
      text: DRAFT_TEXT.formErrors[error],
    }),
  );
  if (seats !== undefined) formErrors.push(...seatFormErrors(seats));
  if (action === 'discard' || action === 'accept' || action === 'send') {
    const typed = fields.reason ?? '';
    const error = reasonError(action === 'discard' ? typed : oneLine(typed));
    if (error === 'reason_required') return seeOther(`${ownPage}?error=${error}`);
    if (error !== null) {
      formErrors.push({ label: DRAFT_TEXT.reason, text: DRAFT_TEXT.reasonErrors[error] });
    }
  }
  if (action === 'accept' && results.length === 0) {
    formErrors.push({ label: DRAFT_TEXT.acceptedResults, text: DRAFT_TEXT.formErrors.no_result });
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
  const call = { token, forward: { ...forward, origin: request.headers.get('origin') } };
  const body = bodyOf(action, fields, { seats, results }, Number(revision));
  let outcome: DraftOutcome;
  if (action === 'send' && id !== null) {
    const sent = await sendAct(id, body, fields.code ?? '', call);
    if (sent.kind === 'code-error') {
      // The reason stays, also hidden in the small form. The typed code is never on the page.
      const hidden = Object.entries({
        action,
        token: field(form, 'token'),
        revision,
        reason: fields.reason ?? '',
      }).map(([name, value]) => ({ name, value }));
      return values(
        422,
        DRAFT_TEXT.codeTitle,
        DRAFT_TEXT.codeLead,
        null,
        [{ label: DRAFT_TEXT.code, text: sent.text }],
        {
          retry: {
            url: `${page}/act`,
            hidden,
            field: 'code',
            label: DRAFT_TEXT.code,
            button: DRAFT_TEXT.codeButton,
          },
        },
      );
    }
    outcome = sent;
  } else {
    outcome = draftOutcome(action, await actDraft({ id, action }, body, call));
  }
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
      // A notice that is not of a saved change: the page of the draft shows the state now.
      if (!outcome.notice.endsWith('-saved')) return seeOther(`${page}?notice=${outcome.notice}`);
      return seeOther(savedPlace(page, action, outcome.notice, seats && kindRowsAfter(seats)));
    case 'conflict': {
      // No typed value to show.
      if (action === 'next-version') return seeOther(`${page}?notice=changed`);
      const [loaded, matrix] = await Promise.all([
        id === null ? undefined : getDraft(token, forward, id),
        id === null || seats === undefined ? undefined : getDraftMatrix(token, forward, id),
      ]);
      // The typed values stay on the page also when the draft cannot be read now.
      if (loaded?.status !== 'ok') {
        return values(409, DRAFT_TEXT.conflictTitle, DRAFT_TEXT.conflictUnknown);
      }
      const { updatedBy, updatedAt } = loaded.value;
      const name = updatedBy.name === '' ? DRAFT_TEXT.unknownPerson : updatedBy.name;
      const lead = DRAFT_TEXT.conflict(name, formatIstDateTime(updatedAt));
      return values(409, DRAFT_TEXT.conflictTitle, lead, loaded.value, [], {
        matrix: matrix?.status === 'ok' ? matrix.value.matrix : null,
      });
    }
    case 'refused': {
      const { refusal } = outcome;
      if (action === 'cancel' || action === 'next-version') {
        return plain(422, DRAFT_TEXT.actionRefusedTitle, DRAFT_TEXT.actionRefused);
      }
      const titles: Partial<Record<DraftAction, string>> = {
        accept: DRAFT_TEXT.acceptRefusedTitle,
        send: DRAFT_TEXT.codeTitle,
      };
      return values(
        refusal === 'send_limit' ? 429 : 422,
        titles[action] ?? DRAFT_TEXT.saveRefusedTitle,
        refusal === undefined ? DRAFT_TEXT.saveRefused : DRAFT_TEXT.refusals[refusal],
      );
    }
    case 'session-ended':
      return seeOther(endedPath(ownPage));
    case 'code-needed': // Only for a send, and sendAct() makes it an error of the code field.
    case 'no-access':
      return plain(403, DRAFT_TEXT.noAccess);
    case 'not-found':
      return plain(404, DRAFT_TEXT.notFound);
    case 'failed':
      return plain(outcome.status, DRAFT_TEXT.actionFailedTitle, DRAFT_TEXT.actionFailed);
  }
}
