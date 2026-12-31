// The duplicate-check queue (R1-26, design §7, §11.2 item 6, planner decisions D11 and D16): the
// filter form, the count of the pairs that match the filter, the pairs oldest first, and the
// keyset paging links. A bad query (a key given 2 times, a value that is not known, a cursor of a
// bad form) shows the form with the ErrorSummary (status 200) and makes no call to the admin
// group; a 400 of the admin group shows the same. proxy.ts checked the session and
// duplicate.read; the admin group checks each call again and writes the audit event of the read.
import { Button, EmptyState, ErrorSummary, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden, redirect } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { FocusHeading } from '../../components/audit/FocusHeading';
import { QueueFilterForm } from '../../components/duplicates/QueueFilterForm';
import { QueueTable } from '../../components/duplicates/QueueTable';
import { getDuplicates, type DuplicateListLoaded } from '../../lib/admin-api.server';
import { pageCall, type PageCall } from '../../lib/drive-page.server';
import {
  countText,
  queueHref,
  queueQuery,
  type DuplicateQueueAnswer,
  type QueuePageQuery,
} from '../../lib/duplicate-view';
import { DUPLICATE_TEXT } from '../../lib/messages';
import type { SearchParams } from '../../lib/search-params';
import { endedPath } from '../../lib/session-ended';

type Query = Record<string, string | string[] | undefined>;

type ListState =
  | { kind: 'bad-query' }
  | { kind: 'loaded'; page: QueuePageQuery; call: PageCall; loaded: DuplicateListLoaded };

const DEFAULT_PAGE: Pick<QueuePageQuery, 'status' | 'drive' | 'age'> = {
  status: 'open',
  drive: null,
  age: null,
};

// The values of the query as 1 text, the key of the cache.
function keyOf(query: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') params.append(key, value);
    else if (Array.isArray(value)) for (const one of value) params.append(key, one);
  }
  return params.toString();
}

// The state of the page for the query: 1 time for each request (generateMetadata and the page).
const readState = cache(async (key: string): Promise<ListState> => {
  const params = new URLSearchParams(key);
  const query: Query = {};
  for (const name of new Set(params.keys())) {
    const values = params.getAll(name);
    query[name] = values.length === 1 ? values[0] : values;
  }
  const read = queueQuery(query);
  if ('error' in read) return { kind: 'bad-query' };
  const call = await pageCall(queueHref(read.page, read.page.cursor));
  const loaded = await getDuplicates(call.token, call.forward, read.api);
  return { kind: 'loaded', page: read.page, call, loaded };
});

function isError(state: ListState): boolean {
  return state.kind === 'bad-query' || state.loaded.status === 'bad_request';
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const state = await readState(keyOf(await searchParams));
  return {
    title: `${isError(state) ? DUPLICATE_TEXT.errorPrefix : ''}${DUPLICATE_TEXT.listTitle}`,
  };
}

function Results({
  page,
  answer,
}: {
  page: QueuePageQuery;
  answer: DuplicateQueueAnswer;
}): ReactElement {
  const { items, nextCursor } = answer;
  return (
    <section aria-labelledby="results">
      <div className="rb-console-results-head">
        <FocusHeading id="results">{DUPLICATE_TEXT.resultsHeading}</FocusHeading>
        <p role="status">{countText(answer.total)}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState title={DUPLICATE_TEXT.emptyTitle} body={DUPLICATE_TEXT.emptyBody} />
      ) : (
        <QueueTable items={items} />
      )}
      {nextCursor === null && page.cursor === null ? null : (
        <nav aria-label={DUPLICATE_TEXT.paging} className="rb-actions rb-console-pages">
          {page.cursor === null ? null : (
            <Button variant="secondary" size="sm" href={queueHref(page, null)}>
              {DUPLICATE_TEXT.firstPage}
            </Button>
          )}
          {nextCursor === null ? null : (
            <Button variant="secondary" size="sm" href={queueHref(page, nextCursor)}>
              {DUPLICATE_TEXT.nextPage}
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

export default async function DuplicateQueuePage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const state = await readState(keyOf(await searchParams));
  const header = <PageStrip title={DUPLICATE_TEXT.heading} />;
  const badFilter = [{ field: 'status', message: DUPLICATE_TEXT.badFilter }];
  if (state.kind === 'bad-query') {
    return (
      <>
        {header}
        <ErrorSummary errors={badFilter} />
        <QueueFilterForm page={DEFAULT_PAGE} drives={[]} hasError />
      </>
    );
  }

  const { page, call, loaded } = state;
  if (loaded.status === 'unauthorized') redirect(endedPath(queueHref(page, page.cursor)));
  if (loaded.status === 'forbidden') forbidden();
  if (loaded.status === 'bad_request') {
    return (
      <>
        {header}
        <ErrorSummary errors={badFilter} />
        <QueueFilterForm page={page} drives={[]} hasError />
      </>
    );
  }
  if (loaded.status !== 'ok') {
    // unavailable, and a 404 (the list route has none): no detail (design §16).
    return (
      <>
        {header}
        <Notice tone="danger" announce>
          <p>{DUPLICATE_TEXT.listError}</p>
          <p>{DUPLICATE_TEXT.requestId(call.forward.requestId)}</p>
        </Notice>
        <QueueFilterForm page={page} drives={[]} />
      </>
    );
  }

  return (
    <>
      {header}
      <QueueFilterForm page={page} drives={loaded.value.drives} />
      <Results page={page} answer={loaded.value} />
    </>
  );
}
