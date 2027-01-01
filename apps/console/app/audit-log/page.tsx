// The audit log (R1-28, design §14, planner decisions D11, D12 and D15): the filter form, the
// events of 1 database (or its database changes), newest first, and the keyset paging links. A
// submit of the form (fromIst or toIst in the query) is checked here and goes to the URL with the
// parameter names of the admin group (redirect, fragment #results). A bad URL or a bad filter
// shows the form with the ErrorSummary (status 200, D15) and makes no call to the admin group.
// proxy.ts checked the session and audit.read; the admin group checks each call again.
import { Button, EmptyState, ErrorSummary, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden, notFound, redirect } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { AuditEventTable } from '../../components/audit/AuditEventTable';
import { AuditFilterForm } from '../../components/audit/AuditFilterForm';
import { AuditNotice } from '../../components/audit/AuditNotice';
import { FocusHeading } from '../../components/audit/FocusHeading';
import { getAuditEvents, type AuditListAnswer, type AuditLoaded } from '../../lib/admin-api.server';
import {
  EMPTY_FORM,
  apiQueryField,
  auditApiQuery,
  auditLinkQuery,
  auditNoticeOf,
  auditPageQuery,
  badFilterErrors,
  badQueryField,
  canExport,
  queryText,
  queryToIstInput,
  readAuditPageQuery,
  validFormValues,
  validateAuditForm,
  type AuditFormField,
  type AuditFormValues,
  type AuditPageQuery,
} from '../../lib/audit-view';
import { pageCall, type PageCall } from '../../lib/drive-page.server';
import { AUDIT_TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';

type SearchParams = Record<string, string | string[] | undefined>;

const PATH = '/audit-log';
const FORM_FIELDS = [
  'db',
  'fromIst',
  'toIst',
  'actorId',
  'actorRole',
  'action',
  'objectType',
  'objectId',
] as const;

type ListState =
  | { kind: 'redirect'; to: string }
  | { kind: 'form-errors'; values: AuditFormValues; errors: { field: string; message: string }[] }
  | { kind: 'bad-query'; values: AuditFormValues; field: AuditFormField | null }
  | { kind: 'loaded'; page: AuditPageQuery; call: PageCall; loaded: AuditLoaded<AuditListAnswer> };

function paramsOf(query: SearchParams): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') params.append(key, value);
    else if (Array.isArray(value)) for (const one of value) params.append(key, one);
  }
  return params;
}

// The values of a submit of the form (1 text each; a repeated key gives its first value).
function submitted(params: URLSearchParams): AuditFormValues {
  const values: AuditFormValues = { ...EMPTY_FORM, db: '' };
  for (const key of FORM_FIELDS) values[key] = params.get(key) ?? '';
  if (values.db === '') values.db = 'central';
  values.source = params.get('source') === 'change' ? 'change' : 'event';
  return values;
}

function withQuery(path: string, query: string): string {
  return query === '' ? path : `${path}?${query}`;
}

// The state of the page for the query: 1 time for each request (generateMetadata and the page).
const readState = cache(async (key: string): Promise<ListState> => {
  const params = new URLSearchParams(key);
  if (params.has('fromIst') || params.has('toIst')) {
    const values = submitted(params);
    const errors = validateAuditForm(values);
    if (errors.length > 0) return { kind: 'form-errors', values, errors };
    return {
      kind: 'redirect',
      to: `${withQuery(PATH, queryText(auditPageQuery(values)))}#results`,
    };
  }
  const page = readAuditPageQuery(params);
  if (page === null) {
    return { kind: 'bad-query', values: validFormValues(params), field: badQueryField(params) };
  }
  const call = await pageCall(withQuery(PATH, queryText(auditLinkQuery(page, null, page))));
  const loaded = await getAuditEvents(call.token, call.forward, auditApiQuery(page));
  return { kind: 'loaded', page, call, loaded };
});

function isError(state: ListState): boolean {
  return (
    state.kind === 'form-errors' ||
    state.kind === 'bad-query' ||
    (state.kind === 'loaded' && state.loaded.status === 'bad_request')
  );
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const state = await readState(paramsOf(await searchParams).toString());
  if (state.kind === 'loaded' && state.loaded.status === 'not_found') notFound();
  return { title: `${isError(state) ? AUDIT_TEXT.errorPrefix : ''}${AUDIT_TEXT.listTitle}` };
}

// The query has a time: a filter in use.
function hasTime(values: AuditFormValues): boolean {
  return values.fromIst !== '' || values.toIst !== '';
}

// The databases of the select when the admin group gave no list.
function knownDatabases(values: AuditFormValues): string[] {
  return values.db === 'central' ? ['central'] : ['central', values.db];
}

function Results({
  page,
  answer,
}: {
  page: AuditPageQuery;
  answer: AuditListAnswer;
}): ReactElement {
  const { items, nextCursor } = answer;
  const linkTo = (cursor: string | null): string =>
    withQuery(PATH, queryText(auditLinkQuery(page, answer.range, { limit: page.limit, cursor })));
  return (
    <section aria-labelledby="results">
      <div className="rb-console-results-head">
        <FocusHeading id="results">{AUDIT_TEXT.resultsHeading}</FocusHeading>
        <p role="status">{AUDIT_TEXT.shown(items.length, page.values.source)}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState title={AUDIT_TEXT.emptyTitle} body={AUDIT_TEXT.emptyBody} />
      ) : (
        <AuditEventTable items={items} source={page.values.source} db={page.values.db} />
      )}
      {nextCursor === null && page.cursor === null ? null : (
        <nav aria-label={AUDIT_TEXT.paging} className="rb-actions rb-console-pages">
          {page.cursor === null ? null : (
            <Button variant="secondary" size="sm" href={linkTo(null)}>
              {AUDIT_TEXT.firstPage}
            </Button>
          )}
          {nextCursor === null ? null : (
            <Button variant="secondary" size="sm" href={linkTo(nextCursor)}>
              {AUDIT_TEXT.nextPage}
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<ReactElement> {
  const query = await searchParams;
  const state = await readState(paramsOf(query).toString());
  if (state.kind === 'redirect') redirect(state.to);
  const notice = auditNoticeOf(query.notice);
  const header = (
    <>
      <PageStrip title={AUDIT_TEXT.heading} />
      {notice === undefined ? null : <AuditNotice notice={notice} />}
    </>
  );
  if (state.kind === 'form-errors') {
    return (
      <>
        {header}
        <ErrorSummary errors={state.errors} />
        <AuditFilterForm
          values={state.values}
          databases={knownDatabases(state.values)}
          errors={state.errors}
        />
      </>
    );
  }
  if (state.kind === 'bad-query') {
    // The summary links to the first bad key of the URL (a general message when it has no field).
    const bad = badFilterErrors(state.field);
    return (
      <>
        {header}
        <ErrorSummary errors={bad.summary} />
        <AuditFilterForm
          values={state.values}
          databases={knownDatabases(state.values)}
          errors={bad.form}
          hasError
          timeInUse={hasTime(state.values)}
        />
      </>
    );
  }

  const { page, call, loaded } = state;
  const values: AuditFormValues = { ...page.values };
  if (loaded.status === 'unauthorized') {
    redirect(endedPath(withQuery(PATH, queryText(auditLinkQuery(page, null, page)))));
  }
  if (loaded.status === 'forbidden') forbidden();
  if (loaded.status === 'not_found') notFound();
  if (loaded.status !== 'ok') {
    // A 400: the field of the parameter that the admin group names (a general message for none).
    const bad =
      loaded.status === 'bad_request' ? badFilterErrors(apiQueryField(loaded.field)) : undefined;
    return (
      <>
        {header}
        {bad === undefined ? null : <ErrorSummary errors={bad.summary} />}
        {loaded.status === 'database_unavailable' ? (
          <Notice tone="danger" announce>
            {AUDIT_TEXT.driveUnavailable(values.db)}
          </Notice>
        ) : null}
        {loaded.status === 'unavailable' ? (
          <Notice tone="danger" announce>
            <p>{AUDIT_TEXT.cannotShow}</p>
            <p>{AUDIT_TEXT.requestId(call.forward.requestId)}</p>
          </Notice>
        ) : null}
        <AuditFilterForm
          values={values}
          databases={knownDatabases(values)}
          errors={bad?.form ?? []}
          hasError={bad !== undefined}
          timeInUse={hasTime(page.values)}
        />
      </>
    );
  }

  const answer = loaded.value;
  values.fromIst = queryToIstInput(answer.range.from) ?? values.fromIst;
  values.toIst = queryToIstInput(answer.range.to) ?? values.toIst;
  // "Export CSV" (D14): the filter of the list with no limit, no cursor and no notice.
  const exportHref =
    call.me !== undefined && canExport(call.me)
      ? withQuery(`${PATH}/export`, queryText(auditLinkQuery(page, answer.range)))
      : undefined;
  return (
    <>
      {header}
      <AuditFilterForm
        values={values}
        databases={answer.databases}
        errors={[]}
        exportHref={exportHref}
        timeInUse={hasTime(page.values)}
      />
      <Results page={page} answer={answer} />
    </>
  );
}
