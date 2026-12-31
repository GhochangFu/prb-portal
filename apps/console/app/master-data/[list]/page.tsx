// 1 list of the master data (R1-107): the filter form, the count of the rows that match, the rows by
// code, and the keyset paging links, which keep the filters. A bad query shows the form with the
// ErrorSummary (status 200) and makes no call to the admin group; a 400 of the admin group shows
// the same. A super admin also has the link to the add form. The admin group checks each call again
// and writes the audit event of each read.
import { Button, EmptyState, ErrorSummary, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { cache, type ReactElement } from 'react';
import { FocusHeading } from '../../../components/audit/FocusHeading';
import { MasterFilterForm } from '../../../components/master-data/MasterFilterForm';
import { MasterTable } from '../../../components/master-data/MasterTable';
import { MasterUnavailable } from '../../../components/master-data/MasterUnavailable';
import { getMasterRows } from '../../../lib/admin-api.server';
import { pageCall, type PageCall } from '../../../lib/drive-page.server';
import {
  listOfPath,
  masterSelectOf,
  masterValue,
  staffOfPage,
} from '../../../lib/master-page.server';
import {
  canChangeMasters,
  MASTER_LIST_META,
  masterCountText,
  masterListHref,
  masterQuery,
  type MasterListKey,
  type MasterPageAnswer,
  type MasterQuery,
} from '../../../lib/master-view';
import { MASTER_TEXT } from '../../../lib/messages';
import type { SearchParams } from '../../../lib/search-params';

type Query = Awaited<SearchParams>;
type Params = Promise<{ list: string }>;
type ListLoaded = Awaited<ReturnType<typeof getMasterRows>>;

const NO_FILTER: MasterQuery = { q: '', parent: '', active: '', cursor: '' };

// The values of the query as 1 text, the key of the cache.
function keyOf(query: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') params.append(key, value);
    else if (Array.isArray(value)) for (const one of value) params.append(key, one);
  }
  return params.toString();
}

interface ListState {
  query: MasterQuery;
  /** undefined: a bad query, with no call to the admin group. */
  read: { call: PageCall; loaded: ListLoaded } | undefined;
}

// The state of the page for the query: 1 time for each request (generateMetadata and the page).
const readState = cache(async (list: MasterListKey, key: string): Promise<ListState> => {
  const params = new URLSearchParams(key);
  const values: Query = {};
  for (const name of new Set(params.keys())) {
    const all = params.getAll(name);
    values[name] = all.length === 1 ? all[0] : all;
  }
  const parsed = masterQuery(list, values);
  if (!parsed.ok) return { query: NO_FILTER, read: undefined };
  const call = await pageCall(masterListHref(list, parsed.query));
  return {
    query: parsed.query,
    read: { call, loaded: await getMasterRows(list, parsed.query, call) },
  };
});

function isBad({ read }: ListState): boolean {
  return read === undefined || read.loaded.status === 'bad_request';
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const list = listOfPath((await params).list);
  const state = await readState(list, keyOf(await searchParams));
  const title = MASTER_TEXT.pageTitle(MASTER_LIST_META[list].label);
  return { title: `${isBad(state) ? MASTER_TEXT.errorPrefix : ''}${title}` };
}

function Results({
  list,
  query,
  answer,
}: {
  list: MasterListKey;
  query: MasterQuery;
  answer: MasterPageAnswer;
}): ReactElement {
  const { items, nextCursor, total } = answer;
  return (
    <section aria-labelledby="results">
      <div className="rb-console-results-head">
        <FocusHeading id="results">{MASTER_TEXT.resultsHeading}</FocusHeading>
        <p role="status">{masterCountText(list, total)}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState title={MASTER_TEXT.emptyTitle} body={MASTER_TEXT.emptyBody} />
      ) : (
        <MasterTable list={list} items={items} />
      )}
      {nextCursor === null && query.cursor === '' ? null : (
        <nav aria-label={MASTER_TEXT.paging} className="rb-actions rb-console-pages">
          {query.cursor === '' ? null : (
            <Button
              variant="secondary"
              size="sm"
              href={masterListHref(list, { ...query, cursor: '' })}
            >
              {MASTER_TEXT.firstPage}
            </Button>
          )}
          {nextCursor === null ? null : (
            <Button
              variant="secondary"
              size="sm"
              href={masterListHref(list, { ...query, cursor: nextCursor })}
            >
              {MASTER_TEXT.nextPage}
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

export default async function MasterListPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const list = listOfPath((await params).list);
  const { label, rowLabel, parent } = MASTER_LIST_META[list];
  const state = await readState(list, keyOf(await searchParams));
  const { query, read } = state;
  const canChange = canChangeMasters(await staffOfPage());
  const header = (
    <PageStrip
      title={label}
      actions={[
        { label: MASTER_TEXT.backToMasters, href: '/master-data', variant: 'secondary' },
        ...(canChange
          ? [
              {
                label: MASTER_TEXT.addLink(rowLabel),
                href: `/master-data/${list}/new`,
                variant: 'primary' as const,
              },
            ]
          : []),
      ]}
    />
  );
  if (read === undefined || read.loaded.status === 'bad_request') {
    return (
      <>
        {header}
        <ErrorSummary errors={[{ field: 'q', message: MASTER_TEXT.badFilter }]} />
        <MasterFilterForm list={list} query={query} parents={null} keepOpen />
      </>
    );
  }
  const { call, loaded } = read;
  const path = masterListHref(list, query);
  const answer = masterValue(loaded, path);
  const parents =
    parent === null || answer === undefined ? null : await masterSelectOf(parent, {}, call, path);
  return (
    <>
      {header}
      {answer === undefined ? <MasterUnavailable requestId={call.forward.requestId} /> : null}
      <MasterFilterForm list={list} query={query} parents={parents} />
      {answer === undefined ? null : <Results list={list} query={query} answer={answer} />}
    </>
  );
}
